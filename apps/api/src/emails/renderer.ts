import {
  creditorRequestContactEmail,
  creditorRequestEmail,
  emailSchemas,
  planSignatureCodeEmail,
  planSignedEmail,
  reportNoticeEmail,
  scheduledReportEmail,
  staffMessage,
  type AutomaticEmail,
  type CreditorRequestContactEmailData,
  type CreditorRequestEmailData,
  type EmailConfig,
  type PlanSignatureCodeEmailData,
  type PlanSignedEmailData,
  type ReportNoticeEmailData,
  type ScheduledReportEmailData,
  type StaffMessageData,
} from '@legarec/contracts';
import Handlebars from 'handlebars';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** From the sources, for the tests: a program gives its own folder, as it is found once built. */
export const TEMPLATES_DIR = fileURLToPath(new URL('../../templates/emails/', import.meta.url));
export interface RenderedEmail {
  subject: string;
  html: string;
}

/** A header must stay on one line: no header can be injected through a subject. */
const oneLine = (value: string) => value.replace(/[\r\n]+/gu, ' ').trim();

/** Renders the kit with the real handlebars library, exactly as its README describes. */
export class EmailRenderer {
  private readonly engine = Handlebars.create();
  private readonly subjects: Record<string, string>;
  private readonly bodies = new Map<string, Handlebars.TemplateDelegate>();

  constructor(private readonly dir: string) {
    const read = (file: string) => readFileSync(join(dir, file), 'utf8');
    this.engine.registerPartial('layout', read('layout.hbs'));
    for (const file of readdirSync(join(dir, 'partials'))) this.engine.registerPartial(basename(file, '.hbs'), read(join('partials', file)));
    this.subjects = JSON.parse(read('subjects.json')) as Record<string, string>;
  }

  renderAutomatic(name: AutomaticEmail, data: unknown, config: EmailConfig): RenderedEmail {
    // The schema drops every unknown key: only the reminders declare `case.access_code`.
    const context = { ...emailSchemas[name].parse(data), config };
    const source = this.subjects[name];
    if (!source) throw new Error(`No subject for ${name}`);
    const subject = oneLine(this.engine.compile(source, { noEscape: true })(context));
    return { subject, html: this.body(name)({ ...context, subject }) };
  }

  renderStaffMessage(data: StaffMessageData, config: EmailConfig): RenderedEmail {
    const parsed = staffMessage.parse(data);
    const subject = oneLine(parsed.message.subject);
    return { subject, html: this.body('staff-message')({ ...parsed, config, subject }) };
  }

  /** A scheduled report (lot U): an addition outside the kit, on its layout. */
  renderScheduledReport(data: ScheduledReportEmailData, config: EmailConfig): RenderedEmail {
    const parsed = scheduledReportEmail.parse(data);
    const subject = oneLine(`Rapport programmé : ${parsed.report.title}`);
    return { subject, html: this.body('scheduled-report')({ ...parsed, config, subject }) };
  }

  /** « Votre rapport mensuel est disponible », to an account of a creditor (proposition 13): an addition outside the kit. */
  renderReportNotice(data: ReportNoticeEmailData, config: EmailConfig): RenderedEmail {
    const parsed = reportNoticeEmail.parse(data);
    const subject = oneLine(`Votre rapport mensuel est disponible : ${parsed.report.month_label}`);
    return { subject, html: this.body('creditor-report-available')({ ...parsed, config, subject }) };
  }

  /** « Une demande du cabinet vous attend » (07/12/2026): an addition outside the kit, on its layout. */
  renderCreditorRequest(data: CreditorRequestEmailData, config: EmailConfig): RenderedEmail {
    const parsed = creditorRequestEmail.parse(data);
    const subject = oneLine('Une demande du cabinet vous attend dans votre espace');
    return { subject, html: this.body('creditor-request')({ ...parsed, config, subject }) };
  }

  /**
   * A request sent by e-mail to the main contact of a creditor without any active account in its space (question 351): an
   * addition outside the kit, on its layout. The reference of the case in the subject, nothing of the debtor.
   */
  renderCreditorRequestContact(data: CreditorRequestContactEmailData, config: EmailConfig): RenderedEmail {
    const parsed = creditorRequestContactEmail.parse(data);
    const subject = oneLine(`Une demande du cabinet sur votre dossier ${parsed.request.reference}`);
    return { subject, html: this.body('creditor-request-contact')({ ...parsed, config, subject }) };
  }

  /** The code of signature of a plan, asked by its debtor (question 449): an addition outside the kit, on its layout. Never the code in the subject. */
  renderPlanSignatureCode(data: PlanSignatureCodeEmailData, config: EmailConfig): RenderedEmail {
    const parsed = planSignatureCodeEmail.parse(data);
    const subject = oneLine(`Votre code de signature : dossier ${parsed.case.reference}`);
    return { subject, html: this.body('plan-signature-code')({ ...parsed, config, subject }) };
  }

  /** « Échéancier signé » (question 449): the confirmation of a signature, the signed PDF joined. An addition outside the kit. */
  renderPlanSigned(data: PlanSignedEmailData, config: EmailConfig): RenderedEmail {
    const parsed = planSignedEmail.parse(data);
    const subject = oneLine(`Échéancier signé : dossier ${parsed.case.reference}`);
    return { subject, html: this.body('plan-signed')({ ...parsed, config, subject }) };
  }

  private body(name: string): Handlebars.TemplateDelegate {
    const known = this.bodies.get(name);
    if (known) return known;
    const compiled = this.engine.compile(readFileSync(join(this.dir, 'templates', `${name}.hbs`), 'utf8'));
    this.bodies.set(name, compiled);
    return compiled;
  }
}
