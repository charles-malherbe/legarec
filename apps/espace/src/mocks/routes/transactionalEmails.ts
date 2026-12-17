import {
  ADDITION_SUBJECTS,
  emailFile,
  isEditableEmail,
  isFirmOnlyEmail,
  TEMPLATE_MAX_BYTES,
  TRANSACTIONAL_EMAILS,
  type Session,
  type TransactionalEmailDetail,
} from '@legarec/contracts';
import { checkEmailTemplate, emailFields } from '@legarec/contracts/emailTemplateCheck';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';
import { administersTeam } from './steering';

type Info = { request: Request; params: Record<string, unknown> };
const FOLDER = '../../../../api/src/emails/__snapshots__/apercu/';
/**
 * « E-mails transactionnels » (13/12/2026), as the API renders them with the demonstration (`apps/api/src/emails/demonstration.ts`):
 * the files its test writes and checks, read as they are (the subject, a blank line, the HTML).
 */
const RENDERED = import.meta.glob<string>('../../../../api/src/emails/__snapshots__/apercu/*.html', { query: '?raw', import: 'default', eager: true });
const rendered = (id: string) => {
  const text = RENDERED[`${FOLDER}${id}.html`];
  if (text === undefined) return null;
  const cut = text.indexOf('\n\n');
  return { subject: text.slice(0, cut), html: text.slice(cut + 2) };
};
/** The files of the kit, as the API gives them to download (lot H3): the subject on the first line, then the body. */
const KIT = '../../../../api/templates/emails/';
const BODIES = import.meta.glob<string>('../../../../api/templates/emails/templates/*.hbs', { query: '?raw', import: 'default', eager: true });
const SUBJECTS = import.meta.glob<Record<string, string>>('../../../../api/templates/emails/subjects.json', { import: 'default', eager: true })[
  `${KIT}subjects.json`
]!;
const kitFile = (id: string) => emailFile(SUBJECTS[id] ?? ADDITION_SUBJECTS[id] ?? '', BODIES[`${KIT}templates/${id}.hbs`] ?? '');

/** What the firm did of each e-mail during the visit: its versions published, and the file waiting. */
interface Published {
  number: number;
  source: string;
  by: string;
  date: string;
}
interface Pending {
  status: 'IMPORTED' | 'RESTORED' | 'WAITING';
  fileName: string;
  source: string;
  accepted: boolean;
  checks: NonNullable<TransactionalEmailDetail['pending']>['checks'];
}
let published: Record<string, Published[]> = {};
let pending: Record<string, Pending> = {};
let cancelled: Record<string, Pending> = {};
export const resetTransactionalEmails = () => {
  published = {};
  pending = {};
  cancelled = {};
};
const today = () => new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Paris' }).format(new Date());
/** As the API: the whole team reads them, as the templates; a reminder by e-mail is a template of « Recouvrement », unknown here. */
const staff = (session: Session) => session.role !== 'CREDITOR';
const imports = (session: Session) => session.role === 'DIRECTOR' || session.role === 'COLLECTION_MANAGER';
const NAMES: Record<string, string> = { DIRECTOR: 'Marie Dubreuil', COLLECTION_MANAGER: 'Camille Laurent' };
const LOCKED = () => HttpResponse.json({ code: 'EMAIL_LOCKED' }, { status: 409 });

const summary = (item: (typeof TRANSACTIONAL_EMAILS)[number]) => {
  const current = published[item.id]?.at(-1);
  return {
    ...item,
    subject: rendered(item.id)?.subject ?? '',
    editable: isEditableEmail(item.id),
    version: current?.number ?? 1,
    status: pending[item.id]?.status ?? ('PUBLISHED' as const),
  };
};
const detail = (item: (typeof TRANSACTIONAL_EMAILS)[number], session: Session): TransactionalEmailDetail => {
  const versions = published[item.id] ?? [];
  const current = versions.at(-1);
  const waiting = pending[item.id];
  const source = current?.source ?? (isFirmOnlyEmail(item.id) ? '' : kitFile(item.id));
  const editable = isEditableEmail(item.id);
  return {
    ...summary(item),
    date: current?.date ?? '—',
    author: current?.by ?? 'Legarec',
    fileName: `${item.id}-v${current?.number ?? 1}.hbs`,
    fileSize: `${(new Blob([source]).size / 1024).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} Ko`,
    source,
    fields: emailFields(item.id),
    pending: waiting ? { fileName: waiting.fileName, accepted: waiting.accepted, checks: waiting.checks, source: waiting.source } : null,
    canImport: editable && imports(session),
    canValidate: editable && administersTeam(session),
    validator: session.activeDelegations.includes('ADMINISTRATIVE')
      ? `Directeur, ou ${session.role === 'DEVELOPER' ? 'Développeur' : 'Responsable'} par délégation`
      : 'Directeur',
    versions: [
      ...[...versions].reverse().map((version) => ({
        number: version.number,
        what: version === current ? 'Version en service' : 'Version archivée',
        who: `${version.by} · ${version.date} · validée par Marie Dubreuil`,
        state: version === current ? ('PUBLISHED' as const) : ('ARCHIVED' as const),
      })),
      { number: 1, what: 'Modèle du kit', who: 'Legarec', state: current ? ('ARCHIVED' as const) : ('PUBLISHED' as const) },
    ],
  };
};
/** One e-mail of the list, read by `allow`; changed only when it is not one of security. */
const onEmail = (
  allow: (session: Session) => boolean,
  act: (item: (typeof TRANSACTIONAL_EMAILS)[number], session: Session, info: Info) => Response | Promise<Response>,
  changes = false,
) =>
  guarded<Info>(allow, (info, session) => {
    const item = TRANSACTIONAL_EMAILS.find((entry) => entry.id === info.params.id);
    if (!item) return notFound();
    if (changes && !isEditableEmail(item.id)) return LOCKED();
    return act(item, session, info);
  });
const keep = (id: string, source: string, fileName: string, status: 'IMPORTED' | 'RESTORED') => {
  const report = checkEmailTemplate(id, source);
  pending[id] = { status, fileName, source, accepted: report.accepted, checks: report.checks };
};

export const transactionalEmailHandlers = [
  http.get(
    '/api/transactional-emails',
    guarded(staff, () => HttpResponse.json({ items: TRANSACTIONAL_EMAILS.map(summary) })),
  ),
  http.get(
    '/api/transactional-emails/:id/preview',
    onEmail(staff, (item, _session, { request }) => {
      const version = new URL(request.url).searchParams.get('version') ?? 'current';
      if (version === 'pending' && !pending[item.id]?.accepted) return notFound();
      // The demonstration is rendered by the API: here, the e-mail of the kit stands for every version.
      const email = rendered(item.id);
      return email ? HttpResponse.json(email) : notFound();
    }),
  ),
  http.get(
    '/api/transactional-emails/:id',
    onEmail(staff, (item, session) => HttpResponse.json(detail(item, session))),
  ),
  // The editor of the espace (14/12/2026): the text checked as an import; its preview, the demonstration of the kit, as above.
  http.post(
    '/api/transactional-emails/:id/draft',
    onEmail(
      imports,
      async (item, _session, { request }) => {
        const { source } = (await request.json()) as { source: string };
        if (new Blob([source]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
        const report = checkEmailTemplate(item.id, source);
        return HttpResponse.json({ accepted: report.accepted, checks: report.checks, preview: report.accepted ? rendered(item.id) : null });
      },
      true,
    ),
  ),
  http.post(
    '/api/transactional-emails/:id/import',
    onEmail(
      imports,
      async (item, _session, { request }) => {
        const { source, fileName } = (await request.json()) as { source: string; fileName: string };
        if (new Blob([source]).size > TEMPLATE_MAX_BYTES) return HttpResponse.json({ code: 'FILE_TOO_LARGE' }, { status: 413 });
        if (pending[item.id]?.status === 'WAITING') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        keep(item.id, source, fileName.trim() || `${item.id}.hbs`, 'IMPORTED');
        return done();
      },
      true,
    ),
  ),
  http.delete(
    '/api/transactional-emails/:id/import',
    onEmail(
      imports,
      (item) => {
        const before = pending[item.id];
        if (before?.status === 'WAITING') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        if (before) cancelled[item.id] = before;
        delete pending[item.id];
        return done();
      },
      true,
    ),
  ),
  http.post(
    '/api/transactional-emails/:id/import/undo',
    onEmail(
      imports,
      (item) => {
        const before = cancelled[item.id];
        if (!before || pending[item.id]) return notFound();
        pending[item.id] = before;
        delete cancelled[item.id];
        return done();
      },
      true,
    ),
  ),
  http.post(
    '/api/transactional-emails/:id/restore',
    onEmail(
      imports,
      async (item, _session, { request }) => {
        const { version } = (await request.json().catch(() => ({}))) as { version?: number };
        const wanted = version ?? 1;
        const source = wanted === 1 ? kitFile(item.id) : published[item.id]?.find((entry) => entry.number === wanted)?.source;
        if (source === undefined) return notFound();
        if (pending[item.id]?.status === 'WAITING') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        keep(item.id, source, `${item.id}-v${wanted}.hbs`, 'RESTORED');
        return done();
      },
      true,
    ),
  ),
  http.post(
    '/api/transactional-emails/:id/submit',
    onEmail(
      imports,
      (item) => {
        const state = pending[item.id];
        if (!state || state.status === 'WAITING' || !state.accepted) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        state.status = 'WAITING';
        return done();
      },
      true,
    ),
  ),
  http.post(
    '/api/transactional-emails/:id/review',
    onEmail(
      administersTeam,
      async (item, session, { request }) => {
        const state = pending[item.id];
        const { approved } = (await request.json()) as { approved: boolean };
        if (state?.status !== 'WAITING') return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
        audit(session, `E-mail « ${item.name} » ${approved ? 'publié' : 'refusé'}`, 'ADMINISTRATIVE');
        if (approved) {
          const versions = (published[item.id] ??= []);
          versions.push({ number: (versions.at(-1)?.number ?? 1) + 1, source: state.source, by: NAMES[session.role] ?? 'Hugo Benali', date: today() });
        }
        delete pending[item.id];
        return done();
      },
      true,
    ),
  ),
];
