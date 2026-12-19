import { exportFileName, reportsCsv, templateSheets, toCsv, type REPORT_FREQUENCY_LABELS } from '@legarec/contracts';
import { renderPage, Report } from '@legarec/documents';
import { createElement } from 'react';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type Attachment, type ResendClient } from '../../emails/resend';
import { ApiError } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { charteAssets } from '../../platform/pdf/charte';
import type { PdfRenderer } from '../../platform/pdf/pdf';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';
import { SettingValues } from '../settings/values';
import { reportHead, reportView } from './report-pdf';
import { extrasOf, readReportExtras } from './report-extras';
import { readTemplate } from './report-templates';
import { readReports, REPORT_RECIPIENT_ROLES } from './reports.service';

export interface ScheduledReportParts {
  /** The rights of the worker: the key is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'composeScheduledReport'>;
  resend: Pick<ResendClient, 'send'>;
  /** The PDF of the charte, as « Générer le PDF » writes it (question 253): the renderer and the folder of the templates. */
  pdf: Pick<PdfRenderer, 'render'>;
  templates: string;
  /** Where « Ouvrir les rapports » leads. */
  staffPortal: string;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: without it, a key only writes to the test addresses. */
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage, attachments: readonly Attachment[]): Promise<void>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/u;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u;

/** Queued by the clock: one task per recipient, in their name (`app.queue_scheduled_reports`). */
export async function queueScheduledReports(asWorker: Run): Promise<number> {
  const [row] = await asWorker((tx) => tx.$queryRaw<{ queued: number }[]>`SELECT app.queue_scheduled_reports() AS queued`);
  return row?.queued ?? 0;
}

/**
 * A scheduled report to one member of the team (lot U), in their name: the figures as their own rights read them, never
 * more; the PDF of the charte (as « Générer le PDF » writes it, without a comment of the AI) and the CSV of the screen
 * attached (question 253, 07/12/2026; recipients of the team only, question 251). The period stops the
 * day before (`until`): a month or a quarter ended, or the month under way for the weekly one. By Resend with the key of
 * the reminders; without it outside production, simulated. One try: a report that failed waits for the next one.
 * Neither the address nor the figures are logged or thrown.
 */
export function scheduledReportJobs({
  asWorker,
  vault,
  emails,
  resend,
  pdf,
  templates,
  staffPortal,
  production,
  real,
  devRecipients,
  simulate,
}: ScheduledReportParts): Record<string, JobDefinition> {
  const assets = charteAssets(templates);
  return {
    'scheduled-report': {
      from: ['STAFF'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const report = typeof payload.report === 'string' && UUID.test(payload.report) ? payload.report : null;
        const until = typeof payload.until === 'string' && DAY.test(payload.until) ? payload.until : null;
        if (!report || !until) throw new GiveUp('UNKNOWN_TASK');
        // Still a member who reads figures, still a recipient of a report still active: asked again now.
        const asApplication = await authorize(async (tx) => {
          const [row] = await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`;
          if (!(REPORT_RECIPIENT_ROLES as readonly string[]).includes(row?.role ?? '')) return false;
          const found = await tx.$queryRaw<{ id: string }[]>`
            SELECT r.id FROM scheduled_reports r WHERE r.id = ${report}::uuid AND r.active AND app.user_id() = ANY (r.recipients)`;
          return found.length === 1;
        });
        const read = await asAuthor(async (tx) => {
          const [settings] = await tx.$queryRaw<{ title: string; frequency: keyof typeof REPORT_FREQUENCY_LABELS; template_id: string | null }[]>`
            SELECT r.title, r.frequency::text AS frequency, r.template_id::text AS template_id FROM scheduled_reports r WHERE r.id = ${report}::uuid`;
          const [me] = await tx.$queryRaw<{ email: string; first_name: string }[]>`SELECT u.email, u.first_name FROM users u WHERE u.id = app.user_id()`;
          if (!settings || !me) return null;
          try {
            // Its template (17/12/2026), read with the rights of the recipient; the standard report without one.
            const template = settings.template_id ? await readTemplate(tx, settings.template_id) : null;
            const data = await readReports(tx, 'all', until);
            const period = settings.frequency === 'QUARTERLY' ? 'quarter' : 'month';
            return { settings, me, template, data, extras: await readReportExtras(tx, 'all', period, until, data, extrasOf(template)) };
          } catch (error) {
            // Refused by PostgreSQL: this person reads no figure any more.
            if (error instanceof ApiError) return null;
            throw error;
          }
        });
        if (!read) throw new GiveUp('NOT_ALLOWED');
        const period = read.settings.frequency === 'QUARTERLY' ? 'quarter' : 'month';
        const current = read.data.periods[period];
        const attachment: Attachment = {
          filename: exportFileName('rapports', until),
          content: new TextEncoder().encode(
            read.template
              ? toCsv(templateSheets(read.data, period, read.template, read.extras).flatMap((sheet) => sheet.blocks))
              : reportsCsv(read.data, period),
          ),
        };
        // The same figures, as the charte writes them: all the creditors the recipient reads, up to the day before.
        let document: Attachment;
        try {
          const head = reportHead(await asApplication((tx) => SettingValues.read(tx)));
          document = {
            filename: `rapport-${until}.pdf`,
            content: await pdf.render(
              renderPage(
                createElement(Report, {
                  data: { ...reportView(read.data, period, null, until, null, dayOf(new Date()), read.template, read.extras), ...head },
                  assets,
                }),
              ),
            ),
          };
        } catch {
          throw new GiveUp('PDF_FAILED');
        }
        const attachments = [document, attachment];
        let message: AutomaticMessage;
        try {
          message = await emails.composeScheduledReport(read.me.email, {
            action_url: `${staffPortal}/rapports`,
            recipient: { first_name: read.me.first_name },
            report: {
              title: read.settings.title,
              period_label: current.text,
              attachment_name: attachment.filename,
              pdf_name: document.filename,
              items: current.kpis.map((item) => ({ label: item.label, value: item.value, sub: item.delta })),
            },
          });
        } catch {
          throw new GiveUp('UNREADABLE_MESSAGE');
        }
        const [stored] = await asWorker(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(read.me.email, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
        if (!key) return simulate(message, attachments);
        try {
          await resend.send(key, message, `scheduled-report/${taskId}`, undefined, attachments);
        } catch (error) {
          if (error instanceof ProviderRefused) throw new GiveUp(error.code);
          throw new GiveUp('UNCERTAIN');
        }
      },
    },
  };
}
