import type { ReportNoticeEmailData } from '@legarec/contracts';
import type { AutomaticMessage, EmailsService } from '../../emails/emails.service';
import { allowedOutsideProduction, ProviderRefused, type ResendClient } from '../../emails/resend';
import { ApiError } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { GiveUp, TryLater } from '../../platform/queue/errors';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Vault } from '../vault/vault';

export interface ReportNoticeParts {
  /** The rights of the worker: the key of Resend is read by them alone. */
  asWorker: Run;
  vault: Pick<Vault, 'open'>;
  emails: Pick<EmailsService, 'composeReportNotice' | 'firmIncomplete'>;
  resend: Pick<ResendClient, 'send'>;
  /** Where « Ouvrir les rapports » leads: « Relevés et rapports » of the creditors' space. */
  partnerPortal: string;
  production: boolean;
  /** « Production » in Paramètres techniques › E-mails (was RESEND_ENV), read again each minute: without it, a key only writes to the test addresses. */
  real: () => boolean;
  devRecipients: readonly string[];
  simulate(message: AutomaticMessage): Promise<void>;
}

/** The month of a task, by its first day: a payload carries identifiers and days only. */
const MONTH = /^\d{4}-(0[1-9]|1[0-2])-01$/u;
const pad = (value: number) => String(value).padStart(2, '0');

/** Queued by the clock: one task per active account of each creditor whose reporting day has come (`app.queue_report_notices`). */
export async function queueReportNotices(asWorker: Run): Promise<number> {
  const [row] = await asWorker((tx) => tx.$queryRaw<{ queued: number }[]>`SELECT app.queue_report_notices() AS queued`);
  return row?.queued ?? 0;
}

/** The data of the notice for the month `2026-11`: « novembre 2026 », « du 01/11/2026 au 30/11/2026 », and the way in. */
export function reportNoticeData(month: string, firstName: string, partnerPortal: string): ReportNoticeEmailData {
  const year = Number(month.slice(0, 4));
  const number = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(year, number, 0)).getUTCDate();
  return {
    action_url: `${partnerPortal}/releves`,
    recipient: { first_name: firstName || undefined },
    report: {
      month_label: new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(Date.UTC(year, number - 1, 1)),
      period_label: `du 01/${pad(number)}/${year} au ${pad(last)}/${pad(number)}/${year}`,
    },
  };
}

/**
 * « Votre rapport mensuel est disponible » to one account of a creditor (proposition 13, question 259), in its name: the
 * account still opens its space, and the month is ended and not before the first mandate, as its own rights read it. No
 * attachment, no figure, no debtor: the report waits in the space. By Resend with the key of the reminders; without it
 * outside production, simulated. One try: a notice reaches a person. Neither the address nor the month are logged.
 */
export function reportNoticeJobs({
  asWorker,
  vault,
  emails,
  resend,
  partnerPortal,
  production,
  real,
  devRecipients,
  simulate,
}: ReportNoticeParts): Record<string, JobDefinition> {
  return {
    'report-notice': {
      from: ['CREDITOR'],
      repeatable: false,
      run: async ({ taskId, payload, asAuthor, authorize }) => {
        const month = typeof payload.month === 'string' && MONTH.test(payload.month) ? payload.month.slice(0, 7) : null;
        if (!month) throw new GiveUp('UNKNOWN_TASK');
        await authorize(async (tx) => {
          const today = dayOf(new Date());
          if (month >= today.slice(0, 7)) return false;
          try {
            const [row] = await tx.$queryRaw<{ data: { since: string | null } }[]>`SELECT app.creditor_reporting(${today}::date) AS data`;
            const since = row?.data.since ?? null;
            return since !== null && month >= since.slice(0, 7);
          } catch (error) {
            // Refused by PostgreSQL: this account opens no space any more.
            if (error instanceof ApiError) return false;
            throw error;
          }
        });
        const me = await asAuthor(async (tx) => {
          const [row] = await tx.$queryRaw<{ email: string; first_name: string }[]>`SELECT u.email, u.first_name FROM users u WHERE u.id = app.user_id()`;
          return row ?? null;
        });
        if (!me) throw new GiveUp('NOT_ALLOWED');
        if (await emails.firmIncomplete()) throw new GiveUp('FIRM_INCOMPLETE');
        let message: AutomaticMessage;
        try {
          message = await emails.composeReportNotice(me.email, reportNoticeData(month, me.first_name, partnerPortal));
        } catch {
          throw new GiveUp('UNREADABLE_MESSAGE');
        }
        const [stored] = await asWorker(
          (tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.service_key('RESEND_API_KEY')`,
        );
        const key = stored?.id && stored.value_cipher ? vault.open(stored.id, stored.value_cipher) : null;
        if (!key && production) throw new TryLater('NO_KEY');
        if (key && !real() && !allowedOutsideProduction(me.email, devRecipients)) throw new GiveUp('DEV_RECIPIENT');
        if (!key) return simulate(message);
        try {
          await resend.send(key, message, `report-notice/${taskId}`);
        } catch (error) {
          if (error instanceof ProviderRefused) throw new GiveUp(error.code);
          throw new GiveUp('UNCERTAIN');
        }
      },
    },
  };
}
