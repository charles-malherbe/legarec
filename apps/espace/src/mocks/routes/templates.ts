import {
  isHideableTemplate,
  isRemovableTemplate,
  keptReason,
  REQUIRED_TEMPLATES,
  TEMPLATE_MAX_BYTES,
  type Session,
  type TemplateDetail,
} from '@legarec/contracts';
import {
  blockOf,
  customTemplate,
  previewable,
  renderPreview as render,
  slug,
  sourceOf,
  TEMPLATE_CATALOGUE as TEMPLATES,
  TEMPLATE_SAMPLES as SAMPLES,
  type StoredTemplate as Stored,
} from '@legarec/contracts/templateCatalogue';
import { checkTemplate } from '@legarec/contracts/templateCheck';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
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
/** Templates of the catalogue removed during the visit (05/12/2026). */
let removed = new Set<string>();
export const resetTemplates = () => {
  cancelled = {};
  progress = {};
  added = [];
  hidden = new Set();
  removed = new Set();
};
const all = () => [...TEMPLATES.filter((item) => !removed.has(item.id)), ...added];
const isCustom = (id: string) => added.some((item) => item.id === id);
/** As the API: hidden but when a mandatory sending needs it, removed but when a reminder uses it. */
const actions = (id: string) => ({
  custom: isCustom(id),
  hideable: isHideableTemplate(id),
  hidden: hidden.has(id),
  removable: isRemovableTemplate(id, isCustom(id)) && !(id in REQUIRED_TEMPLATES),
  kept: keptReason(id, isCustom(id)),
});
/** Offered to send and to generate: neither hidden nor removed (05/12/2026). */
export const offeredTemplate = (code: string) => !hidden.has(code) && !removed.has(code);
/** Hiding and removing take the rights of the validation of templates (05/12/2026). */
const validates = (session: Session) => administersTeam(session);
const today = () => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date());
const staff = (session: Session) => session.role !== 'CREDITOR';
const imports = (session: Session) => session.role === 'DIRECTOR' || session.role === 'COLLECTION_MANAGER';
const detail = (item: Stored, session: Session): TemplateDetail => {
  const state = progress[item.id] ?? { status: 'PUBLISHED', pending: null, by: '', bump: 0 };
  const version = item.version + state.bump;
  const extension = item.kind === 'SMS' ? 'txt' : 'html';
  const { isReminder: _isReminder, ...shown } = item;
  return {
    ...shown,
    ...actions(item.id),
    version,
    block: blockOf(item),
    status: state.status,
    pending: state.pending,
    fileName: `${slug(item.name)}-v${version}.${extension}`,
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
  http.delete(
    '/api/templates/:id',
    onTemplate(validates, (item, session) => {
      if (item.id in REQUIRED_TEMPLATES) return HttpResponse.json({ code: 'TEMPLATE_REQUIRED' }, { status: 409 });
      if (!isRemovableTemplate(item.id, isCustom(item.id))) return HttpResponse.json({ code: 'TEMPLATE_AUTOMATED' }, { status: 409 });
      if (isCustom(item.id)) added = added.filter((entry) => entry.id !== item.id);
      else removed.add(item.id);
      delete progress[item.id];
      delete cancelled[item.id];
      // Without content, as the API: neither name nor text.
      audit(session, 'Modèle supprimé');
      return done();
    }),
  ),
  ...(['hide', 'show'] as const).map((action) =>
    http.post(
      `/api/templates/:id/${action}`,
      onTemplate(validates, (item, session) => {
        if (!isHideableTemplate(item.id)) return HttpResponse.json({ code: 'TEMPLATE_REQUIRED' }, { status: 409 });
        // Already so: PostgreSQL says the state changed since the screen read it.
        if (hidden.has(item.id) === (action === 'hide')) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (action === 'hide') hidden.add(item.id);
        else hidden.delete(item.id);
        audit(session, action === 'hide' ? 'Modèle masqué' : 'Modèle réaffiché');
        return done();
      }),
    ),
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
      const pending = { fileName, accepted: report.accepted, checks: report.checks, previewHtml: report.accepted ? render(source) : '' };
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
      return done();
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
    // An e-mail only: texts wait for lot R (question 210).
    onTemplate(imports, (item) => (item.kind === 'EMAIL' ? done() : HttpResponse.json({ code: 'NOT_AVAILABLE' }, { status: 409 }))),
  ),
];
