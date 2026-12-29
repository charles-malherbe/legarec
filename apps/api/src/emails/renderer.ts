import {
  ADDITION_SUBJECTS,
  contactMessageEmail,
  creditorRequestContactEmail,
  creditorRequestEmail,
  emailSchemas,
  isSecurityEmail,
  L111_8,
  planSignatureCodeEmail,
  planSignedEmail,
  reminderBeforeDueEmail,
  reportNoticeEmail,
  scheduledReportEmail,
  splitEmailFile,
  staffMessage,
  type AutomaticEmail,
  type ContactMessageEmailData,
  type CreditorRequestContactEmailData,
  type CreditorRequestEmailData,
  type EmailConfig,
  type PlanSignatureCodeEmailData,
  type PlanSignedEmailData,
  type ReminderBeforeDueEmailData,
  type ReportNoticeEmailData,
  type ScheduledReportEmailData,
  type StaffMessageData,
} from '@legarec/contracts';
import { plainTextOf, renderEmail, type EmailName, type RenderedEmail } from '@legarec/documents';
import Handlebars from 'handlebars';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export type { RenderedEmail };
/** From the sources, for the tests: a program gives its own folder, as it is found once built. */
export const TEMPLATES_DIR = fileURLToPath(new URL('../../templates/emails/', import.meta.url));

/** The quote of the article L. 111-8 in the kit, whose files are never rewritten: the words of the code take its place (29/12/2026). */
const KIT_QUOTE = /« Les frais de recouvrement entrepris sans titre exécutoire[^»]*»/u;

/** A header must stay on one line: no header can be injected through a subject. */
const oneLine = (value: string) => value.replace(/[\r\n]+/gu, ' ').trim();

/**
 * A version of an e-mail published by the firm (lot H3), or the file waiting for its validation: its subject on the first
 * line, then its body (`splitEmailFile`). `number` null: not published, never kept in the cache.
 */
export interface EmailVersion {
  number: number | null;
  source: string;
}
/** The published versions, by name of the e-mail: read again by whoever sends, before each message. */
export type EmailVersions = Readonly<Partial<Record<string, EmailVersion>>>;
interface Compiled {
  subject: Handlebars.TemplateDelegate;
  body: Handlebars.TemplateDelegate;
}
interface Kit {
  engine: typeof Handlebars;
  subjects: Record<string, string>;
  /** By name and version: each published file is compiled once. */
  compiled: Map<string, Compiled>;
}

/** The schema of each e-mail, for a version of the firm: the same data as its React template receives. */
const SCHEMAS: Record<EmailName, { parse(value: unknown): unknown }> = {
  ...emailSchemas,
  'staff-message': staffMessage,
  'scheduled-report': scheduledReportEmail,
  'creditor-report-available': reportNoticeEmail,
  'creditor-request': creditorRequestEmail,
  'creditor-request-contact': creditorRequestContactEmail,
  'contact-message': contactMessageEmail,
  'plan-signature-code': planSignatureCodeEmail,
  'plan-signed': planSignedEmail,
  'reminder-0': reminderBeforeDueEmail,
};

/**
 * Renders the e-mails. Since lot 2 of the end of Handlebars (15/12/2026), every e-mail is a React Email template of
 * `@legarec/documents`: since 17/12/2026 the firm's own templates (`packages/documents/src/emails/firm/`), and Legarec's
 * additions on their layout. A version
 * published by the firm (lot H3) is still a Handlebars file on the layout and partials of the kit, compiled once by version,
 * until lot 4 turns it into text zones. The e-mails of security always leave as Legarec writes them, whatever is given.
 */
export class EmailRenderer {
  private readonly kit: Kit;

  constructor(
    private readonly dir: string,
    private readonly versions: EmailVersions = {},
    kit?: Kit,
  ) {
    this.kit = kit ?? EmailRenderer.read(dir);
  }

  private static read(dir: string): Kit {
    const read = (file: string) => readFileSync(join(dir, file), 'utf8');
    const engine = Handlebars.create();
    engine.registerPartial('layout', read('layout.hbs'));
    for (const file of readdirSync(join(dir, 'partials')))
      engine.registerPartial(
        basename(file, '.hbs'),
        read(join('partials', file)).replace(KIT_QUOTE, () => L111_8),
      );
    return { engine, subjects: JSON.parse(read('subjects.json')) as Record<string, string>, compiled: new Map() };
  }

  /** The same kit, with these versions in place of Legarec's: what leaves now, or a version shown before it is published. */
  using(versions: EmailVersions): EmailRenderer {
    return new EmailRenderer(this.dir, versions, this.kit);
  }

  /** The subject of an e-mail in the kit (`subjects.json`), or that of an addition outside it: version 1 the firm downloads. */
  kitSubject(name: string): string {
    const subject = this.kit.subjects[name] ?? ADDITION_SUBJECTS[name];
    if (subject === undefined) throw new Error(`No subject for ${name}`);
    return subject;
  }

  /** The body of an e-mail as the kit writes it: version 1 the firm downloads, then changes. */
  kitBody(name: string): string {
    return readFileSync(join(this.dir, 'templates', `${name}.hbs`), 'utf8');
  }

  renderAutomatic(name: AutomaticEmail, data: unknown, config: EmailConfig): Promise<RenderedEmail> {
    // The schema drops every unknown key: only the reminders declare `case.access_code`.
    return this.render(name, data, config);
  }

  renderStaffMessage(data: StaffMessageData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('staff-message', data, config);
  }

  /** A scheduled report (lot U): an addition outside the kit, on its layout. */
  renderScheduledReport(data: ScheduledReportEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('scheduled-report', data, config);
  }

  /** « Votre rapport mensuel est disponible », to an account of a creditor (proposition 13): an addition outside the kit. */
  renderReportNotice(data: ReportNoticeEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('creditor-report-available', data, config);
  }

  /** « Une demande du cabinet vous attend » (07/12/2026): an addition outside the kit, on its layout. */
  renderCreditorRequest(data: CreditorRequestEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('creditor-request', data, config);
  }

  /**
   * A request sent by e-mail to the main contact of a creditor without any active account in its space (question 351): an
   * addition outside the kit, on its layout. The reference of the case in the subject, nothing of the debtor.
   */
  renderContactMessage(data: ContactMessageEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('contact-message', data, config);
  }
  renderCreditorRequestContact(data: CreditorRequestContactEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('creditor-request-contact', data, config);
  }

  /** The code of signature of a plan, asked by its debtor (question 449): an addition outside the kit, on its layout. Never the code in the subject. */
  renderPlanSignatureCode(data: PlanSignatureCodeEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('plan-signature-code', data, config);
  }

  /** « Échéancier signé » (question 449): the confirmation of a signature, the signed PDF joined. An addition outside the kit. */
  renderPlanSigned(data: PlanSignedEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('plan-signed', data, config);
  }

  /** « Rappel avant échéance » (the firm's templates, 17/12/2026): a template only, sent by no rule yet (question 466). */
  renderReminderBeforeDue(data: ReminderBeforeDueEmailData, config: EmailConfig): Promise<RenderedEmail> {
    return this.render('reminder-0', data, config);
  }

  /** The version of the firm if it published one (never for an e-mail of security), else the React template. */
  private async render(name: EmailName, data: unknown, config: EmailConfig): Promise<RenderedEmail> {
    const version = isSecurityEmail(name) ? undefined : this.versions[name];
    if (!version) return renderEmail(name, data, config);
    const { subject, body } = this.compiled(name, version);
    const context = { ...(SCHEMAS[name].parse(data) as object), config };
    // The subject on one line, without escaping (a header, not HTML), then the body, which reads it in its title.
    const line = oneLine(subject(context));
    const html = body({ ...context, subject: line });
    return { subject: line, html, text: plainTextOf(html) };
  }

  private compiled(name: string, version: EmailVersion): Compiled {
    const key = `${name}#${version.number}`;
    const known = version.number === null ? undefined : this.kit.compiled.get(key);
    if (known) return known;
    const file = splitEmailFile(version.source);
    // Checked when it was imported: a file without its subject never reaches here.
    if (file.subject === null) throw new Error(`No subject in the version of ${name}`);
    const made = { subject: this.kit.engine.compile(file.subject, { noEscape: true }), body: this.kit.engine.compile(file.body) };
    if (version.number !== null) this.kit.compiled.set(key, made);
    return made;
  }
}
