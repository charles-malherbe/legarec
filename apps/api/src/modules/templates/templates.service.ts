import {
  directs,
  isOwnTemplate,
  type CustomTemplateKind,
  administersOffice,
  checkTextTemplate,
  TEMPLATE_MAX_BYTES,
  type Role,
  type TemplateCheck,
  type TemplateDetail,
  type TemplateDraft,
  type TemplateRender,
  type templateRenderQuery,
  type templatesData,
  whileHidden,
  type Zones,
} from '@legarec/contracts';
import { smsSegments, withoutMarks } from '@legarec/contracts/templateRender';
import {
  ACCESS_CODE_FIELD,
  catalogueZones,
  billingKindOf,
  customTemplate,
  previewable,
  slug,
  specOf,
  storedSource,
  TEMPLATE_CATALOGUE,
  TEMPLATE_SAMPLES,
  templateFile,
  zonesOfFile,
  type StoredTemplate,
  sampleTables,
} from '@legarec/contracts/templateCatalogue';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { emailConfigOf, firmIncomplete } from '../../emails/config';
import { CONFIG, type Config } from '../../platform/config/config';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, forbidden, notFound } from '../../platform/errors/api-error';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { Outbox } from '../../platform/queue/outbox';
import type { StaffActor } from '../cases/cases.service';
import { samplePrint } from '../remittances/billing-fields';
import { billingPage, firmOf } from '../remittances/billing-pdf.jobs';
import { SettingValues } from '../settings/values';
import { renderSmsText, TemplateEngine } from './engine';
import { exampleFacts, servedTemplate } from './template-test.jobs';
import { servedZones, zonesOfVersion } from './zones';

const date = (value: Date) => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(value);
const size = (text: string) => `${(Buffer.byteLength(text) / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`;
const fullName = (person: { firstName: string; lastName: string } | undefined) => (person ? `${person.firstName} ${person.lastName}` : '');
const MODES: Record<'LETTER' | 'EMAIL', string> = { LETTER: 'Courrier simple', EMAIL: 'E-mail' };
/** As a registered letter says it leaves (`letters.jobs.ts`). */
const REGISTERED = 'Lettre recommandée avec accusé de réception';
/** A text of the firm or a value still between brackets: nothing would leave with it. */
const incompleteZones = (zones: Zones) => Object.values(zones).some((text) => PLACEHOLDER.test(text));

/** The first 30 lines of a report, then how many more: a file badly made is told so, without filling the database. */
/** Who may publish a template: the Director, and the delegate who holds the administrative delegation (04/12/2026). */
export const validatorOf = (holders: readonly Role[]) => {
  // The Developer has the rights of the Director (19/12/2026).
  return holders.includes('COLLECTION_MANAGER') ? 'Directeur, ou Responsable par délégation' : 'Directeur';
};
const SHOWN_CHECKS = 30;
export const shortened = (checks: TemplateCheck[]): TemplateCheck[] =>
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

/** Whoever imports templates, asked of PostgreSQL itself: the guard reads the session, the database the account (« liar »). */
export async function mustImport(tx: Transaction): Promise<void> {
  const [asked] = await tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`;
  if (!directs(asked?.role) && asked?.role !== 'COLLECTION_MANAGER') throw forbidden();
}

/** Templates of the firm: the catalogue, then the versions published here. PostgreSQL decides who changes what. */
@Injectable()
export class TemplatesService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Outbox) private readonly outbox: Outbox,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(TemplateEngine) private readonly engine: TemplateEngine,
  ) {}

  /** The templates added by the firm and not removed, oldest first, as the catalogue shows them. */
  private async added(): Promise<StoredTemplate[]> {
    const rows = await this.database.tx.customTemplate.findMany({ where: { removedAt: null }, orderBy: { createdAt: 'asc' } });
    return rows.map((row) => customTemplate({ code: row.code, name: row.name, kind: row.kind as CustomTemplateKind, date: date(row.createdAt) }));
  }

  /** The catalogue, then the firm's own. */
  private async all(): Promise<StoredTemplate[]> {
    return [...TEMPLATE_CATALOGUE, ...(await this.added())];
  }

  private async item(id: string): Promise<StoredTemplate> {
    const found = (await this.all()).find((entry) => entry.id === id);
    if (!found) throw notFound();
    return found;
  }

  /**
   * Every template may be hidden (question 290); what still uses it once hidden is said beside it. The firm's own alone may be
   * removed (13/12/2026): `custom`.
   */
  private static actions(id: string, hidden: Set<string>) {
    return { custom: !TEMPLATE_CATALOGUE.some((entry) => entry.id === id), hidden: hidden.has(id), whileHidden: whileHidden(id) };
  }

  private async hiddenCodes(): Promise<Set<string>> {
    return new Set((await this.database.tx.hiddenTemplate.findMany({ select: { code: true } })).map((row) => row.code));
  }

  async list(): Promise<z.infer<typeof templatesData>> {
    const published = await this.database.tx.templateVersion.findMany({ where: { state: 'PUBLISHED' }, select: { templateCode: true, publishedAt: true } });
    const hidden = await this.hiddenCodes();
    return {
      items: (await this.all()).map((item) => {
        const { id, name, channel, category, date: created } = item;
        const current = published.find((row) => row.templateCode === id);
        const actions = TemplatesService.actions(id, hidden);
        return {
          id,
          name,
          channel,
          category,
          date: current?.publishedAt ? date(current.publishedAt) : actions.custom ? created : '—',
          uses: 0,
          ...actions,
          billing: billingKindOf(item),
          ready: !actions.custom || current !== undefined,
        };
      }),
    };
  }

  /** Added by the Director or the manager (PostgreSQL checks it again, and that no template in service has the name). */
  async create(name: string, kind: CustomTemplateKind): Promise<{ id: string }> {
    if (TEMPLATE_CATALOGUE.some((entry) => entry.name.toLowerCase() === name.trim().toLowerCase())) throw new ApiError(409, 'CONFLICT');
    const [row] = await this.database.tx.$queryRaw<{ code: string }[]>`SELECT app.add_template(${name.trim()}, ${kind}) AS code`;
    return { id: row!.code };
  }

  /** Hidden or shown again (05/12/2026): every template (question 290). PostgreSQL checks again. */
  async hide(id: string, hide: boolean): Promise<void> {
    await this.item(id);
    await this.database.tx.$executeRaw`SELECT app.hide_template(${id}, ${hide})`;
  }

  /**
   * Removed logically (request of the user, 13/12/2026, which changes question 290 for the firm's own templates alone): it
   * leaves the list and every choice, its versions and the documents written from it are kept, a version waiting for
   * validation is cancelled, it is hidden no more and its name is free again. One of the catalogue is hidden, never removed
   * (409). PostgreSQL checks again who removes it, and that it is one of the firm.
   */
  async remove(id: string): Promise<void> {
    await this.item(id);
    if (TEMPLATE_CATALOGUE.some((entry) => entry.id === id)) throw conflict('TEMPLATE_BUILT_IN');
    await this.database.tx.$executeRaw`SELECT app.remove_template(${id})`;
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
    const zones = servedZones(item, current);
    const source = templateFile(item, zones);
    const version = current?.number ?? 1;
    const { isReminder: _isReminder, zones: specs, ...shown } = item;
    return {
      ...shown,
      ...TemplatesService.actions(id, await this.hiddenCodes()),
      billing: billingKindOf(item),
      ready: !isOwnTemplate(id) || current !== undefined,
      subject: zones.objet ?? null,
      body: zones.corps ?? zones.texte ?? '',
      version,
      date: current?.publishedAt ? date(current.publishedAt) : '—',
      author: current ? fullName(current.importer) : 'Legarec',
      uses: 0,
      status: (pending?.state ?? 'PUBLISHED') as TemplateDetail['status'],
      pending: pending
        ? {
            fileName: pending.fileName,
            accepted: pending.accepted,
            checks: pending.checks as TemplateCheck[],
            zones: zonesOfVersion(item, pending) ?? {},
          }
        : null,
      fileName: `${slug(item.name)}-v${version}.txt`,
      fileSize: size(source),
      source,
      zones: specs.map((zone) => ({ name: zone.name, label: zone.label, max: zone.max, singleLine: zone.singleLine ?? false, text: zones[zone.name] ?? '' })),
      // The access code is offered in a letter alone (question 112).
      fields: specOf(item).fields.filter((code) => code !== ACCESS_CODE_FIELD || item.kind === 'LETTER'),
      canImport: directs(actor.role) || actor.role === 'COLLECTION_MANAGER',
      // Read without acting for anyone: the delegations held say it, and the validation checks them again.
      canValidate: administersOffice({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }),
      validator: validatorOf(actor.delegations.includes('ADMINISTRATIVE') ? [actor.role] : []),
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

  /**
   * The preview of a template as it leaves (13/12/2026), rendered here with Handlebars, never in the browser (the portals
   * refuse `eval`): the version asked (in service, the file imported and waiting, an earlier one), an example of the preview
   * and the values of the firm. A letter in the page of its PDF, an e-mail as it is sent, a text message in segments; an
   * invoice, a quote or a contract (13/12/2026) as its PDF prints it, the example as an issued document. Read only, nothing of
   * a real case.
   */
  async render(id: string, { version, sample, highlight }: z.infer<typeof templateRenderQuery>): Promise<TemplateRender> {
    const item = await this.item(id);
    const index = TEMPLATE_SAMPLES.findIndex((entry) => entry.id === sample);
    if (index < 0) throw new ApiError(422, 'UNKNOWN_SAMPLE');
    return this.renderZones(item, await this.zonesOfVersionAsked(item, version), index, highlight);
  }

  /**
   * The editor of the espace (14/12/2026; zone by zone since 15/12/2026): the text being written, checked as an import is
   * (`checkTextTemplate`, the same report), then rendered as the preview once accepted, with the example chosen. Nothing is
   * kept: saved, it is imported, and checked and validated as any file.
   */
  async draft(id: string, zones: Zones, sample: string, highlight: boolean): Promise<TemplateDraft> {
    await mustImport(this.database.tx);
    const item = await this.item(id);
    if (Buffer.byteLength(storedSource(zones)) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    const index = TEMPLATE_SAMPLES.findIndex((entry) => entry.id === sample);
    if (index < 0) throw new ApiError(422, 'UNKNOWN_SAMPLE');
    const report = checkTextTemplate(specOf(item), zones);
    let render: TemplateRender | null = null;
    if (report.accepted)
      try {
        render = await this.renderZones(item, zones, index, highlight);
      } catch (error) {
        if (!(error instanceof ApiError)) throw error;
      }
    return { accepted: report.accepted, checks: shortened(report.checks), render };
  }

  /**
   * Zones filled with an example of the preview and the values of the firm, as they leave (React since 15/12/2026): a letter
   * in the page of its PDF, an e-mail as it is sent, a text message in segments, an invoice, a quote or a contract as its
   * PDF prints it, the example as an issued document. Read only, nothing of a real case.
   */
  private async renderZones(item: StoredTemplate, zones: Zones, index: number, highlight: boolean): Promise<TemplateRender> {
    const settings = await SettingValues.read(this.database.tx);
    if (item.kind === 'INVOICE' || item.kind === 'CONTRACT') {
      const html = billingPage(this.engine, samplePrint(item, index), firmOf(settings), { zones, highlight });
      return { subject: '', html, segments: [], incomplete: PLACEHOLDER.test(withoutMarks(html)) };
    }
    const { values, invoices } = exampleFacts(index, (field) => settings.text('firm', 'cabinet', field));
    if (item.kind === 'SMS') {
      const text = renderSmsText(zones, values, highlight);
      // A field the example does not give, or a text too long: what would leave nothing.
      if (text === null) throw new ApiError(422, 'TEMPLATE_UNREADABLE');
      return { subject: '', html: '', segments: smsSegments(text), incomplete: PLACEHOLDER.test(withoutMarks(text)) };
    }
    const rendered = this.engine.document(
      {
        kind: item.kind,
        zones,
        values,
        mode: item.registered ? REGISTERED : MODES[item.kind],
        address: (values['debiteur.adresse'] ?? '').split('\n'),
        invoices,
        reference: values['dossier.reference'] ?? '',
        title: item.name,
        ...sampleTables(item.id, index),
      },
      highlight,
    );
    return {
      subject: rendered.subject,
      html: rendered.html,
      segments: [],
      incomplete: PLACEHOLDER.test(rendered.subject) || PLACEHOLDER.test(withoutMarks(rendered.html)),
    };
  }

  /** The zones of a version: in service (the catalogue's until one is published), the file waiting and accepted, or an earlier one. */
  private async zonesOfVersionAsked(item: StoredTemplate, version: z.infer<typeof templateRenderQuery>['version']): Promise<Zones> {
    if (version === 1) return catalogueZones(item);
    const row = await this.database.tx.templateVersion.findFirst({
      where: {
        templateCode: item.id,
        ...(version === 'current'
          ? { state: 'PUBLISHED' as const }
          : version === 'pending'
            ? { state: { in: ['IMPORTED' as const, 'RESTORED' as const, 'WAITING' as const] }, accepted: true }
            : { number: version, state: { in: ['PUBLISHED' as const, 'ARCHIVED' as const] } }),
      },
      orderBy: { createdAt: 'desc' },
      select: { source: true, format: true },
    });
    if (version === 'current') return servedZones(item, row);
    const zones = row && zonesOfVersion(item, row);
    if (!zones) throw notFound();
    return zones;
  }

  /**
   * Checked here (unknown field, access code out of place, required field, HTML, length), then kept for the validation: the
   * zones written in the espace, or a `.txt` file of sections (question 465). A file that holds no section is no template.
   */
  async import(id: string, body: { fileName: string; zones?: Zones | undefined; source?: string | undefined }): Promise<void> {
    const item = await this.item(id);
    if (body.source !== undefined && Buffer.byteLength(body.source) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    const zones = body.zones ?? zonesOfFile(body.source ?? '');
    if (!zones || Object.keys(zones).length === 0 || Object.keys(zones).length > 20) throw new ApiError(422, 'NOT_A_TEMPLATE_FILE');
    const source = storedSource(zones);
    if (Buffer.byteLength(source) > TEMPLATE_MAX_BYTES) throw new ApiError(413, 'FILE_TOO_LARGE');
    if (!Object.keys(zones).every((name) => /^[a-z0-9_-]{1,40}$/u.test(name))) throw new ApiError(422, 'NOT_A_TEMPLATE_FILE');
    const report = checkTextTemplate(specOf(item), zones);
    await this.database.tx.$executeRaw`SELECT app.import_template(${id}, ${source}, ${body.fileName.trim() || 'modele.txt'}, ${report.accepted},
      ${JSON.stringify(shortened(report.checks))}::jsonb, ${report.checks.some((check) => check.level === 'WARNING')}, false)`;
  }

  async cancel(id: string, undo: boolean): Promise<void> {
    await this.item(id);
    await this.database.tx.$executeRaw`SELECT app.cancel_template(${id}, ${undo})`;
  }

  /**
   * A version of before comes back as a new one, checked again, then validated as any other. One written with a condition or
   * a loop, archived by the end of Handlebars (15/12/2026), cannot come back: 409.
   */
  async restore(id: string, number: number | undefined): Promise<void> {
    const item = await this.item(id);
    const wanted = number ?? 1;
    let zones: Zones | null;
    if (wanted === 1) zones = catalogueZones(item);
    else {
      const found = await this.database.tx.templateVersion.findFirst({ where: { templateCode: id, number: wanted }, select: { source: true, format: true } });
      if (!found) throw notFound();
      zones = zonesOfVersion(item, found);
      if (!zones) throw conflict('TEMPLATE_NOT_CONVERTIBLE');
    }
    const report = checkTextTemplate(specOf(item), zones);
    await this.database.tx.$executeRaw`SELECT app.import_template(${id}, ${storedSource(zones)}, ${`${slug(item.name)}-v${wanted}.txt`},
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

  /**
   * « M’envoyer un test » (question 210): an e-mail template, its version in service, with the values of the preview, to
   * the address of whoever asks; the worker writes and sends it. Texts are with lot R: a text template is refused, as is a
   * template or a value of the firm still between brackets, or, in production, Resend without its key.
   */
  async test(id: string): Promise<void> {
    const { tx } = this.database;
    await mustImport(tx);
    const served = await servedTemplate(tx, id);
    if (!served) throw notFound();
    if (served.item.kind === 'SMS') {
      if (incompleteZones(served.zones)) throw conflict('TEMPLATE_INCOMPLETE');
      // To one's own personal mobile (Mon compte), as an e-mail goes to one's own address (11/12/2026).
      const [mine] = await tx.$queryRaw<{ mobile: string }[]>`SELECT mobile FROM app.personal_mobiles() WHERE user_id = app.user_id()`;
      if (!mine) throw conflict('NO_MOBILE');
      await this.outbox.add({ queue: 'sms', name: 'template-test-sms', payload: served.task });
      return;
    }
    if (served.item.kind !== 'EMAIL') throw conflict('NOT_AVAILABLE');
    if (incompleteZones(served.zones)) throw conflict('TEMPLATE_INCOMPLETE');
    if (firmIncomplete(emailConfigOf(await SettingValues.read(tx), this.config))) throw conflict('FIRM_INCOMPLETE');
    if (this.config.NODE_ENV === 'production') {
      const [service] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.service_ready('RESEND_API_KEY') AS ready`;
      if (service?.ready !== true) throw conflict('SERVICE_NOT_READY');
    }
    await this.outbox.add({ queue: 'email', name: 'template-test', payload: served.task });
  }

  /**
   * « Télécharger l’aperçu (PDF) »: the worker writes the PDF of the version in service with an example of the preview.
   * Whoever reads templates; their former previews are removed, so that one at most is kept for each colleague.
   */
  async preview(id: string, sample: string): Promise<{ id: string }> {
    const { tx } = this.database;
    const served = await servedTemplate(tx, id);
    if (!served) throw notFound();
    if (!previewable(served.item)) throw conflict('NOT_AVAILABLE');
    const index = TEMPLATE_SAMPLES.findIndex((entry) => entry.id === sample);
    if (index < 0) throw new ApiError(422, 'UNKNOWN_SAMPLE');
    const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
    await tx.templatePreview.deleteMany({ where: { requestedBy: me!.id } });
    const made = await tx.templatePreview.create({ data: { requestedBy: me!.id, templateCode: served.item.id, sample: index }, select: { id: true } });
    await this.outbox.add({ queue: 'pdf', name: 'template-preview', payload: { preview: made.id } });
    return made;
  }

  /** The PDF once written: 409 while the worker writes it, or with the reason it was not (a value between brackets). */
  async previewFile(id: string): Promise<Buffer> {
    const row = await this.database.tx.templatePreview.findUnique({ where: { id }, select: { status: true, failure: true, pdf: true } });
    if (!row) throw notFound();
    if (row.status === 'PENDING') throw conflict('NOT_READY');
    if (row.status === 'FAILED' || !row.pdf) throw conflict(row.failure ?? 'NOT_AVAILABLE');
    return Buffer.from(row.pdf);
  }
}
