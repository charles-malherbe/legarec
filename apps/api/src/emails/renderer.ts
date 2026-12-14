import {
  ADDITION_SUBJECTS,
  creditorRequestContactEmail,
  creditorRequestEmail,
  emailSchemas,
  isSecurityEmail,
  planSignatureCodeEmail,
  planSignedEmail,
  reportNoticeEmail,
  scheduledReportEmail,
  splitEmailFile,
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
  /** By name, then by name and version: each file is compiled once. */
  compiled: Map<string, Compiled>;
}

/**
 * Renders the kit with the real handlebars library, exactly as its README describes. The files of the kit are never
 * rewritten: they are what leaves until the firm publishes its own version of an e-mail (request of the user, 13/12/2026,
 * lot H3), then that version, compiled once by version. The e-mails of security keep the kit, whatever is given.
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
    for (const file of readdirSync(join(dir, 'partials'))) engine.registerPartial(basename(file, '.hbs'), read(join('partials', file)));
    return { engine, subjects: JSON.parse(read('subjects.json')) as Record<string, string>, compiled: new Map() };
  }

  /** The same kit, with these versions in place of its files: what leaves now, or a version shown before it is published. */
  using(versions: EmailVersions): EmailRenderer {
    return new EmailRenderer(this.dir, versions, this.kit);
  }

  /** The subject of an e-mail in the kit (`subjects.json`), or that of an addition outside it. */
  kitSubject(name: string): string {
    const subject = this.kit.subjects[name] ?? ADDITION_SUBJECTS[name];
    if (subject === undefined) throw new Error(`No subject for ${name}`);
    return subject;
  }

  /** The body of an e-mail as the kit writes it. */
  kitBody(name: string): string {
    return readFileSync(join(this.dir, 'templates', `${name}.hbs`), 'utf8');
  }

  renderAutomatic(name: AutomaticEmail, data: unknown, config: EmailConfig): RenderedEmail {
    // The schema drops every unknown key: only the reminders declare `case.access_code`.
    return this.render(name, { ...emailSchemas[name].parse(data), config });
  }

  renderStaffMessage(data: StaffMessageData, config: EmailConfig): RenderedEmail {
    return this.render('staff-message', { ...staffMessage.parse(data), config });
  }

  /** A scheduled report (lot U): an addition outside the kit, on its layout. */
  renderScheduledReport(data: ScheduledReportEmailData, config: EmailConfig): RenderedEmail {
    return this.render('scheduled-report', { ...scheduledReportEmail.parse(data), config });
  }

  /** « Votre rapport mensuel est disponible », to an account of a creditor (proposition 13): an addition outside the kit. */
  renderReportNotice(data: ReportNoticeEmailData, config: EmailConfig): RenderedEmail {
    return this.render('creditor-report-available', { ...reportNoticeEmail.parse(data), config });
  }

  /** « Une demande du cabinet vous attend » (07/12/2026): an addition outside the kit, on its layout. */
  renderCreditorRequest(data: CreditorRequestEmailData, config: EmailConfig): RenderedEmail {
    return this.render('creditor-request', { ...creditorRequestEmail.parse(data), config });
  }

  /**
   * A request sent by e-mail to the main contact of a creditor without any active account in its space (question 351): an
   * addition outside the kit, on its layout. The reference of the case in the subject, nothing of the debtor.
   */
  renderCreditorRequestContact(data: CreditorRequestContactEmailData, config: EmailConfig): RenderedEmail {
    return this.render('creditor-request-contact', { ...creditorRequestContactEmail.parse(data), config });
  }

  /** The code of signature of a plan, asked by its debtor (question 449): an addition outside the kit, on its layout. Never the code in the subject. */
  renderPlanSignatureCode(data: PlanSignatureCodeEmailData, config: EmailConfig): RenderedEmail {
    return this.render('plan-signature-code', { ...planSignatureCodeEmail.parse(data), config });
  }

  /** « Échéancier signé » (question 449): the confirmation of a signature, the signed PDF joined. An addition outside the kit. */
  renderPlanSigned(data: PlanSignedEmailData, config: EmailConfig): RenderedEmail {
    return this.render('plan-signed', { ...planSignedEmail.parse(data), config });
  }

  /** The subject on one line, without escaping (a header, not HTML), then the body, which reads it in its title. */
  private render(name: string, context: Record<string, unknown>): RenderedEmail {
    const { subject, body } = this.compiled(name);
    const line = oneLine(subject(context));
    return { subject: line, html: body({ ...context, subject: line }) };
  }

  private compiled(name: string): Compiled {
    const version = isSecurityEmail(name) ? undefined : this.versions[name];
    const key = version ? `${name}#${version.number}` : name;
    const known = this.kit.compiled.get(key);
    if (known) return known;
    let made: Compiled;
    if (version) {
      const file = splitEmailFile(version.source);
      // Checked when it was imported: a file without its subject never reaches here.
      if (file.subject === null) throw new Error(`No subject in the version of ${name}`);
      made = { subject: this.kit.engine.compile(file.subject, { noEscape: true }), body: this.kit.engine.compile(file.body) };
    } else made = { subject: this.kit.engine.compile(this.kitSubject(name), { noEscape: true }), body: this.kit.engine.compile(this.kitBody(name)) };
    if (!version || version.number !== null) this.kit.compiled.set(key, made);
    return made;
  }
}
