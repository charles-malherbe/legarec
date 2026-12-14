import { TEMPLATE_MAX_BYTES, whileHidden, type Session, type TemplateDetail } from '@legarec/contracts';
import {
  billingSample,
  blockOf,
  customTemplate,
  previewable,
  slug,
  sourceOf,
  TEMPLATE_CATALOGUE as TEMPLATES,
  TEMPLATE_SAMPLES as SAMPLES,
  type StoredTemplate as Stored,
} from '@legarec/contracts/templateCatalogue';
import { checkTemplate } from '@legarec/contracts/templateCheck';
import { simulatedRender } from '@legarec/contracts/templateRender';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { personalMobileOf } from './account';
import { done, forbidden, guarded, notFound } from '../http';
import { administersTeam } from './steering';

type Info = { request: Request; params: Record<string, unknown> };
type Progress = { status: TemplateDetail['status']; pending: TemplateDetail['pending']; by: string; bump: number };
let progress: Record<string, Progress> = {};
let cancelled: Record<string, Progress> = {};
/** Templates added by the firm during the visit. */
let added: Stored[] = [];
let drawn = 0;
/** Templates hidden during the visit (03/12 and 05/12/2026). */
let hidden = new Set<string>();
/** The file waiting of each template, and the one published here: what the preview renders, as the API. */
let sources: Record<string, { pending?: string; published?: string }> = {};
export const resetTemplates = () => {
  sources = {};
  cancelled = {};
  progress = {};
  added = [];
  hidden = new Set();
};
const all = () => [...TEMPLATES, ...added];
const isCustom = (id: string) => added.some((item) => item.id === id);
/** As the API: every template may be hidden (question 290); those the firm added alone may be removed (13/12/2026). */
const actions = (id: string) => ({ custom: isCustom(id), hidden: hidden.has(id), whileHidden: whileHidden(id) });
/** Offered to send and to generate: not hidden (05/12/2026). */
export const offeredTemplate = (code: string) => !hidden.has(code);
/** Hiding and removing take the rights of the validation of templates (05/12/2026). */
const validates = (session: Session) => administersTeam(session);
const today = () => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date());
const staff = (session: Session) => session.role !== 'CREDITOR';
const imports = (session: Session) => session.role === 'DIRECTOR' || session.role === 'COLLECTION_MANAGER';
const detail = (item: Stored, session: Session): TemplateDetail => {
  const state = progress[item.id] ?? { status: 'PUBLISHED', pending: null, by: '', bump: 0 };
  const version = item.version + state.bump;
  const { isReminder: _isReminder, file: _file, ...shown } = item;
  return {
    ...shown,
    ...actions(item.id),
    version,
    block: blockOf(item),
    status: state.status,
    pending: state.pending,
    fileName: `${slug(item.name)}-v${version}.hbs`,
    fileSize: item.kind === 'SMS' ? '0,2 Ko' : item.kind === 'INVOICE' ? '7,8 Ko' : '6,4 Ko',
    source: sourceOf(item),
    canImport: imports(session),
    canValidate: administersTeam(session),
    validator: session.activeDelegations.includes('ADMINISTRATIVE')
      ? `Directeur, ou ${session.role === 'DEVELOPER' ? 'Développeur' : 'Responsable'} par délégation`
      : 'Directeur',
    samples: SAMPLES,
    versions: [
      { number: version, what: 'Version en service', who: `${item.author} · ${item.date} · validée par Marie Dubreuil`, state: 'PUBLISHED' },
      ...[1, 2]
        .filter((back) => version - back >= 1)
        .map((back) => ({
          number: version - back,
          what: back === 1 ? 'Délai de paiement passé de 15 à 8 jours' : 'Ajout du lien vers l’espace débiteur',
          who: back === 1 ? 'Hugo Benali · 14/08/2026' : `${item.author} · 02/05/2026`,
          state: 'ARCHIVED' as const,
        })),
    ],
  };
};
const onTemplate = (allow: (session: Session) => boolean, resolve: (item: Stored, session: Session, info: Info) => Response | Promise<Response>) =>
  guarded<Info>(allow, (info, session) => {
    const item = all().find((entry) => entry.id === info.params.id);
    return item ? resolve(item, session, info) : notFound();
  });

export const templateHandlers = [
  http.get(
    '/api/templates',
    guarded(staff, () =>
      HttpResponse.json({
        items: all().map(({ id, name, channel, category, date, uses }) => ({
          id,
          name,
          channel,
          category,
          date,
          uses,
          ...actions(id),
        })),
      }),
    ),
  ),
  http.post(
    '/api/templates',
    guarded(imports, async ({ request }, session) => {
      const { name, kind } = (await request.json()) as { name: string; kind: 'LETTER' | 'EMAIL' | 'SMS' };
      const wanted = name.trim();
      if (all().some((item) => item.name.toLowerCase() === wanted.toLowerCase())) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
      const id = `perso-${(++drawn).toString(16).padStart(12, '0')}`;
      added.push(customTemplate({ code: id, name: wanted, kind, date: today() }));
      audit(session, `Modèle « ${wanted} » ajouté`);
      return HttpResponse.json({ id });
    }),
  ),
  ...(['hide', 'show'] as const).map((action) =>
    http.post(
      `/api/templates/:id/${action}`,
      onTemplate(validates, (item, session) => {
        // Already so: PostgreSQL says the state changed since the screen read it.
        if (hidden.has(item.id) === (action === 'hide')) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (action === 'hide') hidden.add(item.id);
        else hidden.delete(item.id);
        audit(session, action === 'hide' ? 'Modèle masqué' : 'Modèle réaffiché');
        return done();
      }),
    ),
  ),
  // A template the firm added (13/12/2026): it leaves the visit, hidden or not; the API keeps it, logically, with its versions.
  http.delete(
    '/api/templates/:id',
    onTemplate(validates, (item, session) => {
      if (!isCustom(item.id)) return HttpResponse.json({ code: 'TEMPLATE_BUILT_IN' }, { status: 409 });
      added = added.filter((entry) => entry.id !== item.id);
      hidden.delete(item.id);
      delete progress[item.id];
      delete cancelled[item.id];
      // Without content, as the API: neither name nor text.
      audit(session, 'Modèle supprimé', 'ADMINISTRATIVE');
      return done();
    }),
  ),
  http.get(
    '/api/templates/:id',
    onTemplate(staff, (item, session) => HttpResponse.json(detail(item, session))),
  ),
  http.post(
    '/api/templates/:id/import',
    onTemplate(imports, async (item, session, { request }) => {
      const { source, fileName } = (await request.json()) as { source: string; fileName: string };
      if (new Blob([source]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
      const report = checkTemplate({ ...item, block: blockOf(item) }, source);
      const pending = { fileName, accepted: report.accepted, checks: report.checks, source };
      sources[item.id] = { ...sources[item.id], pending: report.accepted ? source : undefined };
      progress[item.id] = { status: report.accepted ? 'IMPORTED' : 'PUBLISHED', pending, by: session.userId, bump: progress[item.id]?.bump ?? 0 };
      return done();
    }),
  ),
  http.delete(
    '/api/templates/:id/import',
    onTemplate(imports, (item) => {
      const before = progress[item.id];
      if (before?.status === 'WAITING') return forbidden();
      if (before?.pending) cancelled[item.id] = before;
      progress[item.id] = { status: 'PUBLISHED', pending: null, by: '', bump: before?.bump ?? 0 };
      return done();
    }),
  ),
  // The API keeps the cancelled file for a while: « Annuler » works even after a reload.
  http.post(
    '/api/templates/:id/import/undo',
    onTemplate(imports, (item) => {
      const before = cancelled[item.id];
      if (!before) return notFound();
      progress[item.id] = before;
      delete cancelled[item.id];
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/restore',
    onTemplate(imports, (item, session) => {
      progress[item.id] = { status: 'RESTORED', pending: null, by: session.userId, bump: progress[item.id]?.bump ?? 0 };
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/submit',
    onTemplate(imports, async (item, _session, { request }) => {
      const state = progress[item.id];
      const { acknowledged } = (await request.json()) as { acknowledged: boolean };
      if (!state || state.status === 'PUBLISHED' || state.status === 'WAITING') return forbidden();
      if (state.pending?.checks.some((check) => check.level === 'WARNING') && !acknowledged) return HttpResponse.json({ code: 'WARNINGS' }, { status: 422 });
      state.status = 'WAITING';
      return done();
    }),
  ),
  http.post(
    '/api/templates/:id/review',
    onTemplate(administersTeam, async (item, session, { request }) => {
      const state = progress[item.id];
      const { approved } = (await request.json()) as { approved: boolean };
      if (state?.status !== 'WAITING') return forbidden();
      audit(session, `Modèle « ${item.name} » ${approved ? 'publié' : 'refusé'}`, 'ADMINISTRATIVE');
      progress[item.id] = { status: 'PUBLISHED', pending: null, by: '', bump: state.bump + (approved ? 1 : 0) };
      if (approved && sources[item.id]?.pending) sources[item.id] = { published: sources[item.id]?.pending };
      return done();
    }),
  ),
  // The preview as it leaves (13/12/2026): the same Handlebars as the API, the blocks shown as their text; an invoice, a quote
  // or a contract with the lines of its example.
  http.get(
    '/api/templates/:id/render',
    onTemplate(staff, (item, _session, { request }) => {
      const query = new URL(request.url).searchParams;
      const sample = SAMPLES.find((entry) => entry.id === (query.get('sample') || 'bp'));
      if (!sample) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      const version = query.get('version') ?? 'current';
      const source =
        version === 'pending'
          ? progress[item.id]?.pending?.accepted
            ? sources[item.id]?.pending
            : undefined
          : version === 'current'
            ? (sources[item.id]?.published ?? sourceOf(item))
            : sourceOf(item);
      if (source === undefined) return notFound();
      const billing = item.kind === 'INVOICE' || item.kind === 'CONTRACT' ? billingSample(item) : { lignes: [], values: {} };
      try {
        return HttpResponse.json(
          simulatedRender(item.kind, source, item.subject ?? item.name, { ...sample.values, ...billing.values }, query.get('highlight') === '1', {
            lignes: billing.lignes,
          }),
        );
      } catch {
        return HttpResponse.json({ code: 'TEMPLATE_UNREADABLE' }, { status: 422 });
      }
    }),
  ),
  // The editor of the espace (14/12/2026): the text checked as an import, rendered once accepted; nothing kept.
  http.post(
    '/api/templates/:id/draft',
    onTemplate(imports, async (item, _session, { request }) => {
      const { source, sample: sampleId, highlight } = (await request.json()) as { source: string; sample: string; highlight: boolean };
      if (new Blob([source]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
      const sample = SAMPLES.find((entry) => entry.id === sampleId);
      if (!sample) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      const report = checkTemplate({ ...item, block: blockOf(item) }, source);
      const billing = item.kind === 'INVOICE' || item.kind === 'CONTRACT' ? billingSample(item) : { lignes: [], values: {} };
      let render = null;
      if (report.accepted)
        try {
          render = simulatedRender(item.kind, source, item.subject ?? item.name, { ...sample.values, ...billing.values }, highlight, {
            lignes: billing.lignes,
          });
        } catch {
          render = null;
        }
      return HttpResponse.json({ accepted: report.accepted, checks: report.checks, render });
    }),
  ),
  // A PDF of the example chosen, written at once here; the API has the worker write it.
  http.post(
    '/api/templates/:id/preview',
    onTemplate(staff, async (item, _session, { request }) => {
      const { sample } = (await request.json()) as { sample: string };
      if (!previewable(item)) return HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 });
      if (!SAMPLES.some((entry) => entry.id === sample)) return HttpResponse.json({ code: 'UNKNOWN_SAMPLE' }, { status: 422 });
      return HttpResponse.json({ id: 'apercu' });
    }),
  ),
  http.get(
    '/api/templates/previews/:id/file',
    guarded<Info>(staff, ({ params }) =>
      params.id === 'apercu'
        ? new HttpResponse('%PDF-1.4\n%%EOF\n', { headers: { 'content-type': 'application/pdf', 'content-disposition': 'attachment; filename="apercu.pdf"' } })
        : notFound(),
    ),
  ),
  http.post(
    '/api/templates/:id/test',
    // An e-mail to one's address; an SMS to one's personal mobile of Mon compte, refused without one (11/12/2026).
    onTemplate(imports, (item, session) =>
      item.kind === 'EMAIL'
        ? done()
        : item.kind === 'SMS'
          ? personalMobileOf(session.userId, session)
            ? done()
            : HttpResponse.json({ code: 'NO_MOBILE' }, { status: 409 })
          : HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 }),
    ),
  ),
];
