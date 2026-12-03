import {
  administersOffice,
  REMOVABLE_CATALOGUE_TEMPLATES,
  TEMPLATE_MAX_BYTES,
  type Delegation,
  type TemplateCheck,
  type TemplateDetail,
  type templatesData,
} from '@legarec/contracts';
import { checkTemplate } from '@legarec/contracts/templateCheck';
import {
  blockOf,
  customTemplate,
  renderPreview,
  slug,
  sourceOf,
  TEMPLATE_CATALOGUE,
  TEMPLATE_SAMPLES,
  type StoredTemplate,
} from '@legarec/contracts/templateCatalogue';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database } from '../../platform/database/database';
import { ApiError, notFound } from '../../platform/errors/api-error';
import type { StaffActor } from '../cases/cases.service';

const date = (value: Date) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(value);
const size = (text: string) => `${(Buffer.byteLength(text) / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
const fullName = (person: { firstName: string; lastName: string } | undefined) => (person ? `${person.firstName} ${person.lastName}` : '');
/** The words of a source, for the text shown beside it. */
const textOf = (source: string) =>
  source
    .replace(/\{\{>\s*\w+\s*\}\}/gu, '')
    .replace(/<\/p>\s*<p>/gu, '\n\n')
    .replace(/<br\s*\/?>/gu, '\n')
    .replace(/<[^>]+>/gu, '')
    .replace(/\{\{\s*([\w.]+)\s*\}\}/gu, '{$1}')
    .replace(/&amp;/gu, '&')
    .replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>')
    .replace(/&quot;/gu, '"')
    .trim();

/** The first 30 lines of a report, then how many more: a file badly made is told so, without filling the database. */
/** Who may publish a template: the Director, and the delegates whose delegation is open. */
const validatorOf = (open: readonly Delegation[]) => {
  const delegates = [open.includes('ADMINISTRATIVE') && 'Responsable', open.includes('OFFICE') && 'Développeur'].filter(Boolean);
  return delegates.length ? `Directeur, ou ${delegates.join(' ou ')} par délégation` : 'Directeur';
};
const SHOWN_CHECKS = 30;
const shortened = (checks: TemplateCheck[]): TemplateCheck[] =>
  checks.length <= SHOWN_CHECKS
    ? checks
    : [
        ...checks.slice(0, SHOWN_CHECKS),
        {
          level: checks.slice(SHOWN_CHECKS).some((check) => check.level === 'ERROR')
            ? 'ERROR'
            : checks.slice(SHOWN_CHECKS).some((check) => check.level === 'WARNING')
              ? 'WARNING'
              : 'OK',
          label: `Et ${checks.length - SHOWN_CHECKS} autres points`,
          detail: 'Les premiers sont montrés : corrigez-les, puis importez de nouveau le fichier.',
        },
      ];

/** Templates of the firm: the catalogue, then the versions published here. PostgreSQL decides who changes what. */
@Injectable()
export class TemplatesService {
  constructor(@Inject(Database) private readonly database: Database) {}

  /** The templates added by the firm and not removed, oldest first, as the catalogue shows them. */
  private async added(): Promise<StoredTemplate[]> {
    const rows = await this.database.tx.customTemplate.findMany({ where: { removedAt: null }, orderBy: { createdAt: 'asc' } });
    return rows.map((row) => customTemplate({ code: row.code, name: row.name, kind: row.kind as 'LETTER' | 'EMAIL' | 'SMS', date: date(row.createdAt) }));
  }

  /** The catalogue without the billing templates the firm removed (03/12/2026). */
  private async catalogue(): Promise<StoredTemplate[]> {
    const removed = new Set((await this.database.tx.catalogueTemplateRemoval.findMany({ select: { code: true } })).map((row) => row.code));
    return TEMPLATE_CATALOGUE.filter((entry) => !removed.has(entry.id));
  }

  private async item(id: string): Promise<StoredTemplate> {
    const found = (await this.catalogue()).find((entry) => entry.id === id) ?? (await this.added()).find((entry) => entry.id === id);
    if (!found) throw notFound();
    return found;
  }

  async list(): Promise<z.infer<typeof templatesData>> {
    const published = await this.database.tx.templateVersion.findMany({ where: { state: 'PUBLISHED' }, select: { templateCode: true, publishedAt: true } });
    const added = await this.added();
    return {
      items: [...(await this.catalogue()), ...added].map(({ id, name, channel, category, date: created, usedBy }) => {
        const current = published.find((row) => row.templateCode === id);
        const custom = !TEMPLATE_CATALOGUE.some((entry) => entry.id === id);
        const removable = custom || REMOVABLE_CATALOGUE_TEMPLATES.includes(id);
        return {
          id,
          name,
          channel,
          category,
          date: current?.publishedAt ? date(current.publishedAt) : custom ? created : '—',
          uses: 0,
          custom,
          removable,
          usedBy,
        };
      }),
    };
  }

  /** Added by the Director or the manager (PostgreSQL checks it again, and that no template in service has the name). */
  async create(name: string, kind: 'LETTER' | 'EMAIL' | 'SMS'): Promise<{ id: string }> {
    if ((await this.catalogue()).some((entry) => entry.name.toLowerCase() === name.trim().toLowerCase())) throw new ApiError(409, 'CONFLICT');
    const [row] = await this.database.tx.$queryRaw<{ code: string }[]>`SELECT app.add_template(${name.trim()}, ${kind}) AS code`;
    return { id: row!.code };
  }

  /** A template added by the firm, or a billing one of the catalogue: those of the reminders and the letters are sent. */
  async remove(id: string): Promise<void> {
    if (REMOVABLE_CATALOGUE_TEMPLATES.includes(id)) await this.database.tx.$executeRaw`SELECT app.remove_catalogue_template(${id})`;
    else if (TEMPLATE_CATALOGUE.some((entry) => entry.id === id)) throw new ApiError(409, 'CONFLICT');
    else await this.database.tx.$executeRaw`SELECT app.remove_template(${id})`;
  }

  async detail(actor: StaffActor, id: string): Promise<TemplateDetail> {
    const item = await this.item(id);
    const { tx } = this.database;
    const rows = await tx.templateVersion.findMany({
      where: { templateCode: id, state: { in: ['IMPORTED', 'RESTORED', 'WAITING', 'PUBLISHED', 'ARCHIVED'] } },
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
    const pending = rows.find((row) => row.state === 'IMPORTED' || row.state === 'RESTORED' || row.state === 'WAITING');
    const source = current?.source ?? sourceOf(item);
    const version = current?.number ?? 1;
    const { isReminder: _isReminder, ...shown } = item;
    return {
      ...shown,
      custom: !TEMPLATE_CATALOGUE.some((entry) => entry.id === id),
      removable: !TEMPLATE_CATALOGUE.some((entry) => entry.id === id) || REMOVABLE_CATALOGUE_TEMPLATES.includes(id),
      body: current ? textOf(current.source) : item.body,
      version,
      date: current?.publishedAt ? date(current.publishedAt) : '—',
      author: current ? fullName(current.importer) : 'Legarec',
      uses: 0,
      block: blockOf(item),
      status: (pending?.state ?? 'PUBLISHED') as TemplateDetail['status'],
      pending: pending
        ? {
            fileName: pending.fileName,
            accepted: pending.accepted,
            checks: pending.checks as TemplateCheck[],
            previewHtml: pending.accepted ? renderPreview(pending.source) : '',
          }
        : null,
      fileName: `${slug(item.name)}-v${version}.${item.kind === 'SMS' ? 'txt' : 'html'}`,
      fileSize: size(source),
      source,
      canImport: actor.role === 'DIRECTOR' || actor.role === 'COLLECTION_MANAGER',
      // Read without acting for anyone: the delegations held say it, and the validation checks them again.
      canValidate: administersOffice({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }),
      validator: validatorOf(actor.delegations),
      samples: TEMPLATE_SAMPLES,
      versions: [
        ...rows
          .filter((row) => row.number !== null)
          .map((row) => ({
            number: row.number!,
            what: row.state === 'PUBLISHED' ? 'Version en service' : 'Version archivée',
            who: `${fullName(row.importer)} · ${date(row.publishedAt!)}${row.reviewedBy ? ` · validée par ${reviewers.get(row.reviewedBy) ?? ''}` : ''}`,
            state: row.state === 'PUBLISHED' ? ('PUBLISHED' as const) : ('ARCHIVED' as const),
          })),
        {
          number: 1,
          what: current ? 'Version d’origine' : 'Version en service',
          who: 'Legarec',
          state: current ? ('ARCHIVED' as const) : ('PUBLISHED' as const),
        },
      ],
    };
  }

  /** Checked here (fields, mandatory block, scripts, external resources), then kept for the validation. */
  async import(id: string, source: string, fileName: string): Promise<void> {
    const item = await this.item(id);
    if (Buffer.byteLength(source) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    const report = checkTemplate({ ...item, block: blockOf(item) }, source);
    await this.database.tx.$executeRaw`SELECT app.import_template(${id}, ${source}, ${fileName.trim() || 'modele.html'}, ${report.accepted},
      ${JSON.stringify(shortened(report.checks))}::jsonb, ${report.checks.some((check) => check.level === 'WARNING')}, false)`;
  }

  async cancel(id: string, undo: boolean): Promise<void> {
    await this.item(id);
    await this.database.tx.$executeRaw`SELECT app.cancel_template(${id}, ${undo})`;
  }

  /** A version of before comes back as a new one, checked again, then validated as any other. */
  async restore(id: string, number: number | undefined): Promise<void> {
    const item = await this.item(id);
    const wanted = number ?? 1;
    let source: string;
    if (wanted === 1) source = sourceOf(item);
    else {
      const found = await this.database.tx.templateVersion.findFirst({ where: { templateCode: id, number: wanted }, select: { source: true } });
      if (!found) throw notFound();
      source = found.source;
    }
    const report = checkTemplate({ ...item, block: blockOf(item) }, source);
    await this.database.tx.$executeRaw`SELECT app.import_template(${id}, ${source}, ${`${slug(item.name)}-v${wanted}.${item.kind === 'SMS' ? 'txt' : 'html'}`},
      ${report.accepted}, ${JSON.stringify(shortened(report.checks))}::jsonb, ${report.checks.some((check) => check.level === 'WARNING')}, true)`;
  }

  async submit(id: string, acknowledged: boolean): Promise<void> {
    await this.item(id);
    const pending = await this.database.tx.templateVersion.findFirst({
      where: { templateCode: id, state: { in: ['IMPORTED', 'RESTORED'] } },
      select: { hasWarnings: true },
    });
    // Read again by PostgreSQL, which refuses as well.
    if (pending?.hasWarnings && !acknowledged) throw new ApiError(422, 'WARNINGS');
    await this.database.tx.$executeRaw`SELECT app.submit_template(${id}, ${acknowledged})`;
  }

  async review(id: string, approved: boolean, reason: string | undefined): Promise<void> {
    await this.item(id);
    await this.database.tx.$executeRaw`SELECT app.review_template(${id}, ${approved}, ${reason ?? ''})`;
  }
}
