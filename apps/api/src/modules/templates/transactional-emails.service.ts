import { directs } from '@legarec/contracts';
import {
  administersOffice,
  emailFile,
  emailTemplateCode,
  isEditableEmail,
  isFirmOnlyEmail,
  TEMPLATE_MAX_BYTES,
  TRANSACTIONAL_EMAILS,
  type EmailConfig,
  type TemplateCheck,
  type TransactionalEmail,
  type TransactionalEmailDetail,
  type TransactionalEmailDraft,
  type transactionalEmailPreviewQuery,
} from '@legarec/contracts';
import { checkEmailTemplate, emailFields } from '@legarec/contracts/emailTemplateCheck';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { emailConfigOf } from '../../emails/config';
import { renderDemonstration } from '../../emails/demonstration';
import { EmailRenderer, type EmailVersion, type RenderedEmail } from '../../emails/renderer';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database } from '../../platform/database/database';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';
import type { StaffActor } from '../cases/cases.service';
import { SettingValues } from '../settings/values';
import { mustImport, shortened, validatorOf } from './templates.service';

const date = (value: Date) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(value);
const size = (text: string) => `${(Buffer.byteLength(text) / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
const fullName = (person: { firstName: string; lastName: string } | undefined) => (person ? `${person.firstName} ${person.lastName}` : '');
const PENDING = ['IMPORTED', 'RESTORED', 'WAITING'] as const;
type Item = (typeof TRANSACTIONAL_EMAILS)[number];

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): the e-mails Legarec sends on its own, each rendered as it
 * leaves with the demonstration (`emails/demonstration.ts`) and the values of the firm, never the data of a case. Since the
 * request of the user of 13/12/2026 (lot H3), the firm changes them as the templates of « Recouvrement »: a file downloaded,
 * imported and checked here, submitted, then published by the Director or the holder of the administrative delegation, with
 * the same functions of PostgreSQL, under the code `email:<name>`. The files of the kit are never rewritten: version 1, and
 * what leaves while nothing is published. Those of security stay the kit's (question 459).
 */
@Injectable()
export class TransactionalEmailsService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(EmailRenderer) private readonly renderer: EmailRenderer,
  ) {}

  async list(): Promise<{ items: TransactionalEmail[] }> {
    const firm = await this.firm();
    const rows = await this.database.tx.templateVersion.findMany({
      where: { templateCode: { in: TRANSACTIONAL_EMAILS.map((item) => emailTemplateCode(item.id)) }, state: { in: ['PUBLISHED', ...PENDING] } },
      select: { templateCode: true, state: true, number: true, source: true },
    });
    return {
      items: await Promise.all(
        TRANSACTIONAL_EMAILS.map(async (item) => {
          const mine = rows.filter((row) => row.templateCode === emailTemplateCode(item.id));
          const current = mine.find((row) => row.state === 'PUBLISHED');
          const pending = mine.find((row) => row.state !== 'PUBLISHED');
          const shown = current ? this.renderer.using({ [item.id]: { number: current.number, source: current.source } }) : this.renderer;
          return {
            ...item,
            subject: (await renderDemonstration(shown, item.id, firm, this.config)).subject,
            editable: isEditableEmail(item.id),
            version: current?.number ?? 1,
            status: (pending?.state ?? 'PUBLISHED') as TransactionalEmail['status'],
          };
        }),
      ),
    };
  }

  async detail(actor: StaffActor, id: string): Promise<TransactionalEmailDetail> {
    const item = this.item(id);
    const { tx } = this.database;
    const rows = await tx.templateVersion.findMany({
      where: { templateCode: emailTemplateCode(id), state: { in: ['PUBLISHED', 'ARCHIVED', ...PENDING] } },
      orderBy: { createdAt: 'desc' },
      include: { importer: { select: { firstName: true, lastName: true } } },
    });
    const reviewers = new Map(
      (
        await tx.user.findMany({
          where: { id: { in: rows.flatMap((row) => (row.reviewedBy ? [row.reviewedBy] : [])) } },
          select: { id: true, firstName: true, lastName: true },
        })
      ).map((user) => [user.id, fullName(user)]),
    );
    const current = rows.find((row) => row.state === 'PUBLISHED');
    const pending = rows.find((row) => (PENDING as readonly string[]).includes(row.state));
    const editable = isEditableEmail(id);
    // An e-mail the firm wrote in React Email only (`reminder-0`) has no file of the kit to download.
    const source = current?.source ?? (isFirmOnlyEmail(id) ? '' : this.kitFile(id));
    const version = current?.number ?? 1;
    const firm = await this.firm();
    const shown = current ? this.renderer.using({ [id]: { number: current.number, source: current.source } }) : this.renderer;
    return {
      ...item,
      subject: (await renderDemonstration(shown, item.id, firm, this.config)).subject,
      editable,
      version,
      status: (pending?.state ?? 'PUBLISHED') as TransactionalEmailDetail['status'],
      date: current?.publishedAt ? date(current.publishedAt) : '—',
      author: current ? fullName(current.importer) : 'Legarec',
      fileName: `${id}-v${version}.hbs`,
      fileSize: size(source),
      source,
      fields: emailFields(id),
      pending: pending ? { fileName: pending.fileName, accepted: pending.accepted, checks: pending.checks as TemplateCheck[], source: pending.source } : null,
      // Whoever imports templates, and validates them: the same as for « Recouvrement »; nobody for an e-mail of security.
      canImport: editable && (directs(actor.role) || actor.role === 'COLLECTION_MANAGER'),
      canValidate: editable && administersOffice({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }),
      validator: validatorOf(actor.delegations.includes('ADMINISTRATIVE') ? [actor.role] : []),
      versions: [
        ...rows
          .filter((row) => row.number !== null)
          .map((row) => ({
            number: row.number!,
            what: row.state === 'PUBLISHED' ? 'Version en service' : 'Version archivée',
            who: `${fullName(row.importer)} · ${date(row.publishedAt!)}${row.reviewedBy ? ` · validée par ${reviewers.get(row.reviewedBy) ?? ''}` : ''}`,
            state: row.state === 'PUBLISHED' ? ('PUBLISHED' as const) : ('ARCHIVED' as const),
          })),
        { number: 1, what: 'Modèle du kit', who: 'Legarec', state: current ? ('ARCHIVED' as const) : ('PUBLISHED' as const) },
      ],
    };
  }

  /**
   * The e-mail as it leaves with the demonstration: the version in service (the kit until one is published), the file waiting
   * and accepted by the checks, or an earlier one. A reminder (`reminder-1` to `reminder-3`) is a template of « Recouvrement »:
   * unknown here, as any other name. A file the demonstration cannot fill: 422.
   */
  async preview(id: string, { version }: z.infer<typeof transactionalEmailPreviewQuery> = { version: 'current' }): Promise<{ subject: string; html: string }> {
    const item = this.item(id);
    const chosen = await this.version(id, version);
    const firm = await this.firm();
    try {
      const { subject, html } = await renderDemonstration(chosen ? this.renderer.using({ [id]: chosen }) : this.renderer, item.id, firm, this.config);
      return { subject, html };
    } catch {
      throw new ApiError(422, 'TEMPLATE_UNREADABLE');
    }
  }

  /**
   * The editor of the espace (14/12/2026): the text being written, checked as an import is, then rendered with the
   * demonstration once accepted. Nothing is kept; never for an e-mail of security (409).
   */
  async draft(id: string, source: string): Promise<TransactionalEmailDraft> {
    const item = this.editable(id);
    await mustImport(this.database.tx);
    if (Buffer.byteLength(source) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    const report = checkEmailTemplate(id, source);
    let preview: RenderedEmail | null = null;
    if (report.accepted) {
      const firm = await this.firm();
      try {
        preview = await renderDemonstration(this.renderer.using({ [id]: { number: null, source } }), item.id, firm, this.config);
      } catch {
        preview = null;
      }
    }
    return { accepted: report.accepted, checks: shortened(report.checks), preview: preview && { subject: preview.subject, html: preview.html } };
  }

  /** Checked here (fields of the e-mail, layout, scripts, external resources, subject), then kept for the validation. */
  async import(id: string, source: string, fileName: string): Promise<void> {
    this.editable(id);
    if (Buffer.byteLength(source) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    await this.keep(id, source, fileName.trim() || `${id}.hbs`, false);
  }

  async cancel(id: string, undo: boolean): Promise<void> {
    this.editable(id);
    await this.database.tx.$executeRaw`SELECT app.cancel_template(${emailTemplateCode(id)}, ${undo})`;
  }

  /** « Revenir au modèle du kit » (version 1, by default), or an earlier version: a new one, checked again, validated as any other. */
  async restore(id: string, number: number | undefined): Promise<void> {
    this.editable(id);
    const wanted = number ?? 1;
    let source: string;
    if (wanted === 1) source = this.kitFile(id);
    else {
      const found = await this.database.tx.templateVersion.findFirst({
        where: { templateCode: emailTemplateCode(id), number: wanted },
        select: { source: true },
      });
      if (!found) throw notFound();
      source = found.source;
    }
    await this.keep(id, source, `${id}-v${wanted}.hbs`, true);
  }

  async submit(id: string, acknowledged: boolean): Promise<void> {
    this.editable(id);
    await this.database.tx.$executeRaw`SELECT app.submit_template(${emailTemplateCode(id)}, ${acknowledged})`;
  }

  async review(id: string, approved: boolean, reason: string | undefined): Promise<void> {
    this.editable(id);
    await this.database.tx.$executeRaw`SELECT app.review_template(${emailTemplateCode(id)}, ${approved}, ${reason ?? ''})`;
  }

  private item(id: string): Item {
    const item = TRANSACTIONAL_EMAILS.find((entry) => entry.id === id);
    if (!item) throw notFound();
    return item;
  }

  /** Known, and not one of security: those keep the kit, whoever asks (409, as PostgreSQL refuses their versions too). */
  private editable(id: string): Item {
    const item = this.item(id);
    if (!isEditableEmail(id)) throw conflict('EMAIL_LOCKED');
    return item;
  }

  /** The file of the kit, as the firm downloads it: its subject on the first line, then its body. */
  private kitFile(id: string): string {
    return emailFile(this.renderer.kitSubject(id), this.renderer.kitBody(id));
  }

  private async keep(id: string, source: string, fileName: string, restored: boolean): Promise<void> {
    const report = checkEmailTemplate(id, source);
    await this.database.tx.$executeRaw`SELECT app.import_template(${emailTemplateCode(id)}, ${source}, ${fileName}, ${report.accepted},
      ${JSON.stringify(shortened(report.checks))}::jsonb, ${report.checks.some((check) => check.level === 'WARNING')}, ${restored})`;
  }

  /** The version asked: none for the kit (version 1, or in service while nothing is published), else its file. */
  private async version(id: string, version: z.infer<typeof transactionalEmailPreviewQuery>['version']): Promise<EmailVersion | null> {
    if (version === 1) return null;
    const row = await this.database.tx.templateVersion.findFirst({
      where: {
        templateCode: emailTemplateCode(id),
        ...(version === 'current'
          ? { state: 'PUBLISHED' as const }
          : version === 'pending'
            ? { state: { in: [...PENDING] }, accepted: true }
            : { number: version, state: { in: ['PUBLISHED' as const, 'ARCHIVED' as const] } }),
      },
      orderBy: { createdAt: 'desc' },
      select: { number: true, source: true },
    });
    if (row) return { number: row.number, source: row.source };
    if (version === 'current') return null;
    throw notFound();
  }

  /** As the e-mails leave: a value the firm has not typed stays between brackets; one that cannot be read stops them all. */
  private async firm(): Promise<EmailConfig> {
    const values = await SettingValues.read(this.database.tx);
    try {
      return emailConfigOf(values, this.config);
    } catch {
      throw conflict('FIRM_INCOMPLETE');
    }
  }
}
