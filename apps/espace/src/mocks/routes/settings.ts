import {
  AI_JOURNAL_PAGE,
  aiJournalBlocks,
  newMailbox,
  removeMailboxBody,
  canAccessTechnicalSettings,
  firmGroups,
  isFirmIdentity,
  isLetterMode,
  isServiceMode,
  SERVICE_MODES,
  tcxApiOf,
  turnsOn,
  INTERNAL_SECRETS,
  secretValueIssue,
  SERVICE_SECRETS,
  type ServiceSecret,
  type AiJournalEntry,
  type GdprRequest,
  type Mailbox,
  type SecretItem,
  newServiceAccount,
  type ServiceAccountItem,
  type Session,
  type SettingsHub,
  settingProblems,
  maintenanceSettingsOf,
  maintenanceState,
  technicalGroups,
  directs,
  newPersonalToken,
  PERSONAL_TOKEN_DAYS,
  PERSONAL_TOKENS_MAX,
  type PersonalTokenItem,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit, auditEntries, resetAudit } from '../audit';
import { exportResponse, done, forbidden, guarded, notFound } from '../http';
import { closeMailboxRequest, mailboxRequests, resetMailboxRequests } from '../mailboxRequests';
import { asInMockup } from '../settingsDemo';
import { settingReads } from '../state';
import { administers, administersTeam } from './steering';

type Info = { request: Request; params: Record<string, unknown> };
const staff = (session: Session) => session.role !== 'CREDITOR';

const seedGroups = () => ({ firm: asInMockup(firmGroups()), technical: asInMockup(technicalGroups()) });
let groups = seedGroups();

/**
 * As the API (17/12/2026): a scheduled maintenance within « Prévenir les utilisateurs » is announced with the answers;
 * here with the frame of the espace, which is read again every minute.
 */
export function plannedMaintenanceHeaders(): Record<string, string> {
  const section = groups.technical.flatMap((group) => group.items).find((item) => item.id === 'maintenance');
  const planned = section ? maintenanceState(maintenanceSettingsOf(section.blocks.flatMap((block) => block.fields))).planned : null;
  return planned
    ? { 'X-Cents-Separator': 'point', 'X-Maintenance-Starts': planned.startsAt, ...(planned.endsAt ? { 'X-Maintenance-Ends': planned.endsAt } : {}) }
    : {};
}
const cabinetField = (field: string) =>
  groups.firm
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')
    ?.blocks.flatMap((block) => block.fields)
    .find((item) => item.id === field);
/** A value of Paramètres › Cabinet, as the documents of the firm print it. */
export const firmText = (field: string) => cabinetField(field)?.value ?? '';
/** Tests only: the Director has typed this value. */
export const setFirmText = (field: string, value: string) => {
  const item = cabinetField(field);
  if (item) item.value = value;
};
/**
 * As the API says « En service » on the tile of the assistant (`aiSetup`): its switch on, a provider, both models, both
 * prices, and an address in https for a provider compatible with OpenAI; outside production, « Simulé » is a provider
 * (13/12/2026).
 */
const aiServing = () => {
  const fields = new Map(
    groups.technical
      .flatMap((group) => group.items)
      .find((item) => item.id === 'assistant')
      ?.blocks.flatMap((block) => block.fields)
      .map((field) => [field.id, field]) ?? [],
  );
  const text = (id: string) => fields.get(id)?.value.trim() ?? '';
  return (
    fields.get('enabled')?.checked === true &&
    ['provider', 'fast', 'advanced', 'price-input', 'price-output'].every((id) => text(id) !== '') &&
    (text('provider') !== 'Compatible OpenAI' || text('base-url').startsWith('https://'))
  );
};
const SCOPES: Record<string, 'firm' | 'technical'> = { firm: 'firm', techniques: 'technical' };
const scopeOf = (value: unknown) => SCOPES[String(value)] ?? null;
const canRead = (scope: 'firm' | 'technical', session: Session) => (scope === 'technical' ? canAccessTechnicalSettings(session) : staff(session));
const canEdit = (scope: 'firm' | 'technical', session: Session) => (scope === 'technical' ? directs(session.role) : administersTeam(session));
const seesMembers = (session: Session) => session.role !== 'CLAIMS_OFFICER';
/** The GDPR registry names debtors: no access for the Developer, nor beyond one's duty for officers. */
const keepsRegistry = (session: Session) => administers(session);
/** As the API: the erasure asked by a debtor, the Director alone (question 248). */
const erases = (session: Session) => directs(session.role);

const seedSecrets = (): SecretItem[] =>
  (
    [
      ['k-resend', 'RESEND_API_KEY', 'Resend', 'il y a 2 min', '02/10/2026', 'VALID'],
      ['k-box', 'MAILBOX_SECRETS_KEY', 'Boîtes OVH (chiffrement des mots de passe)', 'il y a 1 min', '24/08/2026', 'EXPIRING'],
      ['k-ovh', 'OVH_API_APP_SECRET', 'API OVHcloud (boîtes e-mail)', 'il y a 1 h', '24/08/2026', 'VALID'],
      ['k-msb', 'MYSENDINGBOX_API_KEY', 'MySendingBox (lettres recommandées)', 'il y a 4 min', '15/09/2026', 'VALID'],
      ['k-s3', 'S3_SECRET_KEY', 'OVHcloud Object Storage (fichiers)', 'il y a 3 min', '15/09/2026', 'VALID'],
      ['k-sms', 'SMSPARTNER_API_KEY', 'SMS Partner', 'il y a 14 min', '30/09/2026', 'VALID'],
      ['k-3cx', 'TCX_API_CLIENT_SECRET', '3CX (API Call Control)', 'en continu', '01/09/2026', 'EXPIRING'],
      ['k-access', 'ACCESS_CODE_KEY', INTERNAL_SECRETS.ACCESS_CODE_KEY, 'en continu', '06/11/2026', 'VALID'],
    ] as const
  ).map(([id, name, service, used, rotated, status]) => ({
    id,
    name,
    internal: name in INTERNAL_SECRETS,
    service,
    environment: 'Production',
    used,
    rotated,
    status,
  }));
let secrets = seedSecrets();
/**
 * As `app.service_ready` of the API: a key of a sending service is in the vault and valid (« Expire bientôt » still is).
 * Revoked, or being revoked, or never typed: nothing leaves (`SERVICE_NOT_READY`).
 */
export const serviceReady = (name: 'RESEND_API_KEY' | 'MYSENDINGBOX_API_KEY') =>
  secrets.some((entry) => entry.name === name && (entry.status === 'VALID' || entry.status === 'EXPIRING'));
/** How many times a section was saved. */
let versions: Record<string, number> = {};

const box = (id: string, local: string, holder: string | null, kind: Mailbox['kind'], usedMb: number, connection: Mailbox['connection'] = 'OK'): Mailbox => ({
  id,
  address: `${local}@legarec.fr`,
  holder,
  kind,
  usedMb,
  sizeMb: 5000,
  connection,
  protected: kind === 'SHARED',
  problem: null,
  removing: false,
  // As the API (10/12/2026): never recouvrement@, never that of a collaborator still active.
  removable: kind !== 'SHARED' && !ACTIVE_HOLDERS.includes(holder ?? ''),
  redirections: [],
  autoReply: null,
});
const ACTIVE_HOLDERS = ['Camille Laurent', 'Thomas Giraud', 'Hugo Benali', 'Sarah Morel'];
const seedBoxes = (): Mailbox[] => [
  box('b1', 'recouvrement', null, 'SHARED', 2140),
  box('b2', 'cl', 'Camille Laurent', 'MEMBER', 1280),
  box('b3', 'tg', 'Thomas Giraud', 'MEMBER', 910),
  box('b4', 'hb', 'Hugo Benali', 'MEMBER', 640, 'PASSWORD_NEEDED'),
  box('b5', 'sm', 'Sarah Morel', 'MEMBER', 720),
  box('b6', 'administratif', null, 'FUNCTION', 330),
  // A collaborator who left (Équipe › Lucas Perrin, désactivé): their mailbox may be removed.
  box('b7', 'lp', 'Lucas Perrin', 'MEMBER', 410),
];
let boxes = seedBoxes();
let boxHistory: { id: string; when: string; who: string; onBehalfOf: string | null; what: string }[] = [];
const logBox = (session: Session, what: string) => {
  audit(session, what, 'TECHNICAL');
  boxHistory = [
    {
      id: `h${boxHistory.length + 1}`,
      when: 'À l’instant',
      who: `${session.firstName} ${session.lastName}`,
      onBehalfOf: directs(session.role) ? null : session.directorName,
      what,
    },
    ...boxHistory,
  ];
};
/** Fictitious password, drawn at random for each call like the API would do. */
const drawPassword = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'[byte % 56]).join('');

/** Service accounts of n8n (lot X): the token is drawn here and answered once, never kept. */
const seedServiceAccounts = (): ServiceAccountItem[] => [
  { id: 'sa-n8n', name: 'n8n', scopes: ['STATUS'], createdBy: 'Thomas Giraud', created: '2 déc. 2026', renewed: 'Hier à 09:12', used: 'il y a 3 min' },
];
let serviceAccounts = seedServiceAccounts();
/** Claude by MCP (21/12/2026): the live tokens of each member, by their account; the token itself is never kept. */
let personalTokens = new Map<string, PersonalTokenItem[]>();
const claudeOpen = () =>
  groups.technical
    .flatMap((group) => group.items)
    .find((item) => item.id === 'integrations')
    ?.blocks.flatMap((block) => block.fields)
    .some((field) => field.id === 'claude' && field.kind === 'switch' && field.checked) ?? false;
const drawPersonalToken = () =>
  `lgp_${[...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 43)}`;
const drawServiceToken = () =>
  `lgs_${[...crypto.getRandomValues(new Uint8Array(32))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 43)}`;

const seedRegistry = (): GdprRequest[] => [
  {
    id: 'g1',
    receivedOn: '2026-11-03',
    dueOn: '2026-12-03',
    daysLeft: 9,
    kind: 'ACCESS',
    debtor: 'Paul Meunier',
    caseId: 'meunier',
    origin: 'E-mail du débiteur',
    status: 'OPEN',
  },
  {
    id: 'g2',
    receivedOn: '2026-11-17',
    dueOn: '2026-12-17',
    daysLeft: 23,
    kind: 'RECTIFICATION',
    debtor: 'Atelier Mistral',
    caseId: 'demo',
    origin: 'Courrier',
    status: 'OPEN',
  },
];
let registry = seedRegistry();
/** What an erasure would anonymize: one case; the case of Paul Meunier is still under way (fictitious). */
const erasureOf = (item: GdprRequest) => ({
  cases: 1,
  digest: 'a'.repeat(64),
  blockers: [...(item.caseId === 'meunier' ? ['OPEN_CASE' as const] : []), ...(item.status === 'OPEN' ? [] : ['REQUEST_CLOSED' as const])],
  homonyms: 0,
  warning: null,
});
export const addGdprRequest = (item: Pick<GdprRequest, 'kind' | 'debtor' | 'caseId' | 'origin'>) => {
  registry = [...registry, { ...item, id: `g${registry.length + 1}`, receivedOn: '2026-11-24', dueOn: '2026-12-24', daysLeft: 30, status: 'OPEN' }];
};
const STRICT_CAPS = { calls: 2, emails: 2, sms: 1, letters: 2 };
/** Contact cap of a channel, as set in Paramètres du cabinet > Relances. An unreadable value never lifts the cap. */
export const contactCap = (field: 'calls' | 'emails' | 'sms' | 'letters') => {
  const cap = Number(
    groups.firm
      .flatMap((group) => group.items)
      .find((item) => item.id === 'relances')
      ?.blocks[0]?.fields.find((item) => item.id === field)?.value,
  );
  return Number.isInteger(cap) && cap > 0 ? cap : STRICT_CAPS[field];
};
/** A value of Paramètres du cabinet › Relances, as set in the simulation: the hours day by day (question 160). */
export const relancesText = (field: string) =>
  groups.firm
    .flatMap((group) => group.items)
    .find((item) => item.id === 'relances')
    ?.blocks.flatMap((block) => block.fields)
    .find((item) => item.id === field)?.value ?? '';
/** Paramètres techniques › Secrets et clés: the address of the 3CX instance, null until typed. */
export const pbxUrl = () =>
  groups.technical
    .flatMap((group) => group.items)
    .find((item) => item.id === 'secrets')
    ?.blocks.flatMap((block) => block.fields)
    .find((item) => item.id === 'instance')
    ?.value.trim() || null;
/** « Licence 3CX » of Paramètres techniques › Téléphonie (19/12/2026), as the API reads it: with the API unless 4 extensions. */
export const tcxApi = () =>
  tcxApiOf(
    groups.technical
      .flatMap((group) => group.items)
      .find((item) => item.id === 'telephonie')
      ?.blocks.flatMap((block) => block.fields)
      .find((item) => item.id === 'licence')?.value,
  );
settingReads.tcxApi = tcxApi;
/**
 * « Signature des courriers » (questions 308 and 378): the Directors in office of the demonstration (Marie Dubreuil, the
 * account `ad`, created first), the one chosen to sign, and the images each one put, found clean two seconds later.
 */
const DIRECTORS = [
  { id: '0193a7f2-6c1e-7b3d-9f40-00000000000a', account: 'ad', name: 'Marie Dubreuil' },
  { id: '0193a7f2-6c1e-7b3d-9f40-00000000000b', account: '', name: 'Julien Morel' },
];
type OwnImage = { on: string; status: 'PENDING' | 'CLEAN'; since: number };
let signerChosen: string | null = null;
let signatureImages = new Map<string, OwnImage[]>();
const imagesOf = (directorId: string) =>
  (signatureImages.get(directorId) ?? []).map((image) =>
    image.status === 'PENDING' && Date.now() - image.since >= 2_000 ? Object.assign(image, { status: 'CLEAN' as const }) : image,
  );
/** One image for all the Directors (13/12/2026), kept under this key whoever put it. */
const FIRM = 'firm';
const withImage = (_directorId: string) => imagesOf(FIRM).some((image) => image.status === 'CLEAN');
const firmSigner = () => DIRECTORS.find((item) => item.id === signerChosen) ?? DIRECTORS[0]!;
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
export const resetSettings = () => {
  signerChosen = null;
  signatureImages = new Map();
  versions = {};
  resetMailboxRequests();
  resetAudit();
  groups = seedGroups();
  secrets = seedSecrets();
  serviceAccounts = seedServiceAccounts();
  personalTokens = new Map();
  boxes = seedBoxes();
  boxHistory = [];
  registry = seedRegistry();
};

const SIZES = [1000, 5000, 10000];
const edits = (session: Session) => canEdit('technical', session);
const onBox = (resolve: (item: Mailbox, session: Session, info: Info) => Response | Promise<Response>) =>
  guarded<Info>(edits, (info, session) => {
    const item = boxes.find((entry) => entry.id === info.params.id);
    return item ? resolve(item, session, info) : notFound();
  });

/** The journal of the assistant, from the mockup (Reglages, iaLogRows): only the summary of a case exists so far. */
const AI_JOURNAL: AiJournalEntry[] = (
  [
    ['2026-11-23T09:42:00Z', 'DOS-2026-0142', 'Camille Laurent', 'ACCEPTED'],
    ['2026-11-23T09:15:00Z', 'DOS-2026-0170', 'Camille Laurent', 'MODIFIED'],
    ['2026-11-23T08:58:00Z', 'DOS-2026-0151', 'Thomas Giraud', 'ACCEPTED'],
    ['2026-11-22T16:20:00Z', 'DOS-2026-0098', 'Hugo Benali', 'REPORTED'],
    ['2026-11-22T15:03:00Z', 'DOS-2026-0181', 'Sarah Morel', 'MODIFIED'],
    ['2026-11-22T13:47:00Z', 'DOS-2026-0177', 'Thomas Giraud', 'IGNORED'],
  ] as const
).map(([at, caseReference, colleague, decision], index) => ({
  id: `ia-${index + 1}`,
  at,
  feature: 'CASE_SUMMARY',
  caseReference,
  input: `${index + 2} factures, ${12 + index} événements, ${1480 + index * 37} caractères`,
  model: 'modele-avance',
  promptVersion: 'synthese-dossier-v2',
  outcome: 'SUGGESTED',
  decision,
  colleague,
  tokens: 620 + index * 15,
  costMicro: 4200 + index * 130,
}));

export const settingsHandlers = [
  http.get(
    '/api/firm-signature',
    guarded(staff, (_info: Info, session) => {
      const director = directs(session.role);
      // One image for all the Directors (13/12/2026), whoever put it.
      const images = imagesOf(FIRM);
      const shown = images.find((image) => image.status === 'CLEAN');
      const latest = images[0];
      const signer = firmSigner();
      return HttpResponse.json({
        canChoose: director,
        directors: DIRECTORS.map((item) => ({ id: item.id, name: item.name, image: withImage(item.id) })),
        signer: { id: signer.id, name: signer.name, image: withImage(signer.id), chosen: signerChosen === signer.id },
        own: director
          ? {
              shown: shown ? { on: shown.on, size: '48 Ko' } : null,
              latest: latest && latest.status !== 'CLEAN' ? { on: latest.on, status: latest.status } : null,
            }
          : null,
      });
    }),
  ),
  http.put(
    '/api/firm-signature/signer',
    // As the API: a Director only; the signer shown when it was confirmed, or 409.
    guarded(staff, async ({ request }: Info, session) => {
      if (!directs(session.role)) return forbidden();
      const body = (await request.json()) as { directorId: string; current: string | null };
      if (body.current !== firmSigner().id) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      if (!DIRECTORS.some((item) => item.id === body.directorId)) return HttpResponse.json({ code: 'INVALID', fields: ['directorId'] }, { status: 422 });
      signerChosen = body.directorId;
      audit(session, 'Directeur signataire changé');
      return done();
    }),
  ),
  http.post(
    '/api/firm-signature/image',
    // As the API: a Director, for their own signature; a PNG or a JPEG.
    guarded(staff, ({ request }: Info, session) => {
      const own = DIRECTORS.find((item) => item.account === session.userId);
      if (!directs(session.role) || !own) return forbidden();
      if (!['image/png', 'image/jpeg'].includes((request.headers.get('content-type') ?? '').split(';')[0]!.trim()))
        return HttpResponse.json({ code: 'REFUSED' }, { status: 415 });
      signatureImages.set(FIRM, [{ on: today(), status: 'PENDING', since: Date.now() }, ...imagesOf(FIRM)]);
      audit(session, 'Image de signature d’un Directeur déposée');
      return done();
    }),
  ),
  http.delete(
    '/api/firm-signature/image',
    guarded(staff, (_info: Info, session) => {
      const own = DIRECTORS.find((item) => item.account === session.userId);
      if (!directs(session.role) || !own) return forbidden();
      signatureImages.delete(FIRM);
      audit(session, 'Image de signature d’un Directeur retirée');
      return done();
    }),
  ),
  http.get(
    '/api/settings/:scope',
    guarded<Info>(staff, ({ params }, session) => {
      const scope = scopeOf(params.scope);
      if (!scope) return notFound();
      if (!canRead(scope, session)) return forbidden();
      const hub: SettingsHub = {
        canEdit: canEdit(scope, session),
        groups: groups[scope].map((group) => ({
          label: group.label,
          tiles: group.items
            .filter((item) => item.id !== 'users' || seesMembers(session))
            .map((item) => ({
              id: item.id,
              title: item.title,
              description: item.description,
              icon: item.icon,
              ...(item.id === 'assistant'
                ? aiServing()
                  ? { status: 'En service', statusTone: 'success' as const }
                  : { status: 'Coupé', statusTone: 'warning' as const }
                : { status: item.status, statusTone: item.tone }),
            })),
        })),
      };
      return HttpResponse.json(hub);
    }),
  ),
  http.get(
    '/api/settings/:scope/:id',
    guarded<Info>(staff, ({ params }, session) => {
      const scope = scopeOf(params.scope);
      if (!scope) return notFound();
      if (!canRead(scope, session)) return forbidden();
      const item = groups[scope].flatMap((group) => group.items).find((entry) => entry.id === params.id);
      if (!item) return notFound();
      // Bank details and the mode of the letters: the Director only, not even under a delegation.
      const blocks = directs(session.role)
        ? item.blocks
        : item.blocks.map((entry) =>
            entry.id === 'bank' || entry.id === 'letters' ? { ...entry, fields: entry.fields.map((field) => ({ ...field, locked: true })) } : entry,
          );
      const tables = (item.tables ?? []).map((entry) =>
        entry.id === 'audit'
          ? { ...entry, rows: [...auditEntries().map((line) => [line.date, line.who, line.onBehalfOf, line.what, '—']), ...entry.rows] }
          : entry,
      );
      return HttpResponse.json({
        id: item.id,
        version: versions[`${scope}.${item.id}`] ?? 0,
        canEdit: canEdit(scope, session),
        blocks,
        tables,
        notes: item.notes ?? [],
      });
    }),
  ),
  http.put(
    '/api/settings/:scope/:id',
    guarded<Info>(staff, async ({ params, request }, session) => {
      const scope = scopeOf(params.scope);
      if (!scope) return notFound();
      if (!canEdit(scope, session)) return forbidden();
      const item = groups[scope].flatMap((group) => group.items).find((entry) => entry.id === params.id);
      if (!item) return notFound();
      const sent = (await request.json()) as Record<string, string | boolean>;
      const key = `${scope}.${item.id}`;
      const shown = new URL(request.url).searchParams.get('version');
      if (shown === null || !/^\d+$/u.test(shown)) return HttpResponse.json({ code: 'INVALID', fields: ['version'] }, { status: 422 });
      if (Number(shown) !== (versions[key] ?? 0)) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      // Only what really changes is checked, stored and written in the journal.
      const stored = new Map(item.blocks.flatMap((entry) => entry.fields).map((field) => [field.id, field]));
      const changes = Object.fromEntries(
        Object.entries(sent).filter(([key, next]) => {
          const field = stored.get(key);
          return field && !field.locked && field.kind !== 'value' && next !== (field.kind === 'switch' ? field.checked : field.value);
        }),
      );
      const problems = settingProblems(item, changes);
      if (Object.keys(problems).length) return HttpResponse.json({ code: 'INVALID', fields: Object.keys(problems) }, { status: 422 });
      if (Object.keys(changes).length === 0) return done();
      const bank = Object.keys(changes).filter((key) => scope === 'firm' && isFirmIdentity(item.id, key));
      if (bank.length > 0) {
        if (!directs(session.role)) return forbidden();
        // The journal names the fields, never their values.
        audit(session, `Identifiants du cabinet modifiés : ${bank.join(', ')}`);
      }
      const mode = Object.keys(changes).find((key) => scope === 'firm' && isLetterMode(item.id, key));
      if (mode !== undefined) {
        if (!directs(session.role)) return forbidden();
        audit(session, `Courriers MySendingBox passés en ${changes[mode] === 'Production' ? 'production' : 'test'}`);
      }
      // The modes of the services (07/12/2026): each change said in the journal, as the API does.
      for (const field of Object.keys(changes).filter((id) => scope === 'technical' && isServiceMode(item.id, id)))
        audit(
          session,
          `${SERVICE_MODES[`${item.id}.${field}`]!.label} : ${(SERVICE_MODES[`${item.id}.${field}`]!.said ?? ['en production', 'hors production'])[turnsOn(changes[field]!) ? 0 : 1]}`,
          'TECHNICAL',
        );
      audit(session, `Paramètres modifiés : ${item.title}`, scope === 'technical' ? 'TECHNICAL' : 'ADMINISTRATIVE');
      versions[key] = (versions[key] ?? 0) + Object.keys(changes).length;
      item.blocks = item.blocks.map((entry) => ({
        ...entry,
        fields: entry.fields.map((field) => {
          const next = changes[field.id];
          if (next === undefined || field.locked || field.kind === 'value') return field;
          return typeof next === 'boolean' ? { ...field, checked: next } : { ...field, value: next };
        }),
      }));
      return done();
    }),
  ),
  http.get(
    '/api/secrets',
    guarded(canAccessTechnicalSettings, () => HttpResponse.json({ items: secrets })),
  ),
  http.post(
    '/api/secrets',
    guarded<Info>(edits, async ({ request }, session) => {
      // The value is never kept nor sent back.
      const { name, value } = (await request.json()) as { name: ServiceSecret; value: string };
      if (secretValueIssue(name, value)) return HttpResponse.json({ code: 'INVALID', fields: ['value'] }, { status: 422 });
      if (secrets.some((entry) => entry.name === name && entry.status !== 'REVOKED')) return HttpResponse.json({ code: 'SECRET_EXISTS' }, { status: 409 });
      audit(session, `Secret ajouté : ${name}`, 'TECHNICAL');
      secrets = [
        ...secrets,
        {
          id: `k${secrets.length}`,
          name,
          internal: false,
          service: SERVICE_SECRETS[name],
          environment: 'Production',
          used: 'jamais',
          rotated: 'Aujourd’hui',
          status: 'VALID',
        },
      ];
      return done();
    }),
  ),
  http.post(
    '/api/secrets/:id/:action',
    guarded<Info>(edits, async ({ params, request }, session) => {
      const item = secrets.find((entry) => entry.id === params.id);
      if (params.action === 'keep' && !directs(session.role)) return forbidden();
      // Internal keys are drawn here: renewed without a value, never revoked.
      if (!item || (item.internal && params.action !== 'rotate')) return notFound();
      if (params.action === 'rotate') {
        const { value } = (await request.json()) as { value?: string };
        if (Boolean(value) === item.internal || (value && secretValueIssue(item.name, value)))
          return HttpResponse.json({ code: 'INVALID', fields: ['value'] }, { status: 422 });
      }
      const director = directs(session.role);
      // Revoking in production needs the Director: the Developer only asks for it.
      const next = {
        rotate: { status: 'VALID' as const, rotated: 'Aujourd’hui' },
        revoke: { status: director ? ('REVOKED' as const) : ('REVOKE_PENDING' as const) },
        keep: director ? { status: 'VALID' as const } : null,
      }[String(params.action)];
      // A revoked secret never comes back, and a pending request only waits for the Director.
      const allowed = {
        VALID: ['rotate', 'revoke'],
        EXPIRING: ['rotate', 'revoke'],
        REVOKE_PENDING: director ? ['revoke', 'keep'] : [],
        REVOKED: [] as string[],
      }[item.status];
      if (!next) return notFound();
      if (!allowed.includes(String(params.action))) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      // Revoked by the Director, the key is deleted: it leaves the list.
      secrets =
        next.status === 'REVOKED' ? secrets.filter((entry) => entry !== item) : secrets.map((entry) => (entry === item ? { ...entry, ...next } : entry));
      audit(
        session,
        `Secret ${item.name} : ${{ rotate: 'renouvelé', revoke: director ? 'révoqué' : 'révocation demandée', keep: 'révocation refusée' }[String(params.action)]}`,
        'TECHNICAL',
      );
      return done();
    }),
  ),
  http.get(
    '/api/personal-tokens',
    guarded(staff, (_info, session) => HttpResponse.json({ enabled: claudeOpen(), items: personalTokens.get(session.userId) ?? [] })),
  ),
  http.post(
    '/api/personal-tokens',
    guarded<Info>(staff, async ({ request }, session) => {
      const parsed = newPersonalToken.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const mine = personalTokens.get(session.userId) ?? [];
      if (mine.length >= PERSONAL_TOKENS_MAX) return HttpResponse.json({ code: 'CONFLICT' }, { status: 409 });
      const expires = new Date(Date.now() + PERSONAL_TOKEN_DAYS * 86_400_000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
      personalTokens.set(session.userId, [
        ...mine,
        { id: `pt${Date.now()}${mine.length}`, name: parsed.data.name, created: 'Aujourd’hui', expires, used: 'jamais' },
      ]);
      audit(session, 'Jeton de Claude (MCP) créé');
      return HttpResponse.json({ token: drawPersonalToken(), expires });
    }),
  ),
  http.delete(
    '/api/personal-tokens/:id',
    guarded<Info>(staff, ({ params }, session) => {
      const mine = personalTokens.get(session.userId) ?? [];
      if (!mine.some((entry) => entry.id === params.id)) return notFound();
      personalTokens.set(
        session.userId,
        mine.filter((entry) => entry.id !== params.id),
      );
      audit(session, 'Jeton de Claude (MCP) révoqué');
      return done();
    }),
  ),
  http.get(
    '/api/service-accounts',
    guarded(canAccessTechnicalSettings, () => HttpResponse.json({ items: serviceAccounts })),
  ),
  http.post(
    '/api/service-accounts',
    guarded<Info>(edits, async ({ request }, session) => {
      const parsed = newServiceAccount.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { name, scopes } = parsed.data;
      if (serviceAccounts.some((entry) => entry.name === name)) return HttpResponse.json({ code: 'NAME_TAKEN' }, { status: 409 });
      serviceAccounts = [
        ...serviceAccounts,
        { id: `sa${serviceAccounts.length + 1}`, name, scopes, createdBy: 'Vous', created: 'Aujourd’hui', renewed: 'À l’instant', used: 'jamais' },
      ];
      audit(session, `Compte de service créé : ${scopes.length} portées`, 'TECHNICAL');
      return HttpResponse.json({ token: drawServiceToken() });
    }),
  ),
  http.post(
    '/api/service-accounts/:id/:action',
    guarded<Info>(edits, ({ params }, session) => {
      const item = serviceAccounts.find((entry) => entry.id === params.id);
      if (!item || !['renew', 'revoke'].includes(String(params.action))) return notFound();
      if (params.action === 'revoke') {
        // Revoked at once: it leaves the list, the audit keeps its trace.
        serviceAccounts = serviceAccounts.filter((entry) => entry !== item);
        audit(session, 'Compte de service révoqué', 'TECHNICAL');
        return done();
      }
      serviceAccounts = serviceAccounts.map((entry) => (entry === item ? { ...entry, renewed: 'À l’instant' } : entry));
      audit(session, 'Jeton d’un compte de service renouvelé', 'TECHNICAL');
      return HttpResponse.json({ token: drawServiceToken() });
    }),
  ),
  http.get(
    '/api/mailboxes',
    guarded(canAccessTechnicalSettings, () =>
      HttpResponse.json({
        items: boxes,
        sizes: SIZES,
        // Without a mailbox (made, being made or found at OVH) nor a request: never offered twice (10/12/2026).
        holders: [{ id: 'nf', name: 'Nadia Faure' }].filter((item) => !boxes.some((entry) => entry.holder === item.name && !entry.removing)),
        history: boxHistory,
        // As the contract says: the account behind a request stays in the simulation.
        requests: mailboxRequests().map(({ id, holder, local, requestedBy }) => ({
          id,
          holder,
          local,
          requestedBy,
          taken: boxes.some((box) => box.address === `${local}@legarec.fr`),
        })),
      }),
    ),
  ),
  http.post(
    '/api/mailboxes',
    guarded<Info>(edits, async ({ request }, session) => {
      const body = (await request.json()) as { requestId?: string; sizeMb: number };
      const asked = mailboxRequests().find((item) => item.id === body.requestId);
      if (body.requestId !== undefined && !asked) return HttpResponse.json({ code: 'REQUEST_GONE' }, { status: 409 });
      // The address and the holder come from the request, never from the screen.
      const parsed = newMailbox.safeParse(asked ? { local: asked.local.toLowerCase(), holderId: asked.memberId, sizeMb: body.sizeMb } : body);
      if (!parsed.success || !SIZES.includes(parsed.data.sizeMb)) return HttpResponse.json({ code: 'INVALID' }, { status: 422 });
      const { local, sizeMb } = parsed.data;
      if (boxes.some((item) => item.address.toLowerCase() === `${local}@legarec.fr`)) return HttpResponse.json({ code: 'ADDRESS_TAKEN' }, { status: 409 });
      const holder = asked?.holder ?? { nf: 'Nadia Faure' }[parsed.data.holderId ?? ''] ?? null;
      if (!asked && holder && boxes.some((item) => item.holder === holder)) return HttpResponse.json({ code: 'HOLDER_HAS_MAILBOX' }, { status: 409 });
      if (asked) closeMailboxRequest(asked.id);
      const item = { ...box(`b${boxes.length + 1}`, local, holder, holder ? 'MEMBER' : 'FUNCTION', 0), sizeMb };
      boxes = [...boxes, item];
      logBox(session, `Boîte ${item.address} créée`);
      return HttpResponse.json({ password: drawPassword() });
    }),
  ),
  http.delete(
    '/api/mailboxes/requests/:id',
    guarded<Info>(edits, ({ params }, session) => {
      const asked = mailboxRequests().find((item) => item.id === params.id);
      if (!asked) return notFound();
      closeMailboxRequest(asked.id);
      logBox(session, `Demande de boîte refusée : ${asked.local}@legarec.fr`);
      return done();
    }),
  ),
  http.post(
    '/api/mailboxes/:id/password',
    onBox((item, session) => {
      if (item.protected) return forbidden();
      boxes = boxes.map((entry) => (entry.id === item.id ? { ...entry, connection: 'OK' } : entry));
      logBox(session, `Mot de passe de ${item.address} changé`);
      return HttpResponse.json({ password: drawPassword() });
    }),
  ),
  http.post(
    '/api/mailboxes/:id/redirections',
    onBox(async (item, session, { request }) => {
      const { to } = (await request.json()) as { to: string };
      boxes = boxes.map((entry) =>
        entry.id === item.id ? { ...entry, redirections: [...entry.redirections, { id: `r${entry.redirections.length + 1}`, to }] } : entry,
      );
      logBox(session, `Redirection de ${item.address} vers ${to}`);
      return done();
    }),
  ),
  http.put(
    '/api/mailboxes/:id/redirections/:redirection',
    onBox(async (item, session, { request, params }) => {
      const { to } = (await request.json()) as { to: string };
      boxes = boxes.map((entry) =>
        entry.id === item.id ? { ...entry, redirections: entry.redirections.map((r) => (r.id === params.redirection ? { ...r, to } : r)) } : entry,
      );
      logBox(session, `Redirection de ${item.address} modifiée vers ${to}`);
      return done();
    }),
  ),
  http.delete(
    '/api/mailboxes/:id/redirections/:redirection',
    onBox((item, session, { params }) => {
      boxes = boxes.map((entry) => (entry.id === item.id ? { ...entry, redirections: entry.redirections.filter((r) => r.id !== params.redirection) } : entry));
      logBox(session, `Redirection de ${item.address} supprimée`);
      return done();
    }),
  ),
  http.put(
    '/api/mailboxes/:id/auto-reply',
    onBox(async (item, session, { request }) => {
      // The shared mailbox only receives: not even an automatic reply leaves it.
      if (item.protected) return forbidden();
      const autoReply = (await request.json()) as NonNullable<Mailbox['autoReply']>;
      boxes = boxes.map((entry) => (entry.id === item.id ? { ...entry, autoReply } : entry));
      logBox(session, `Réponse automatique de ${item.address} enregistrée`);
      return done();
    }),
  ),
  http.delete(
    '/api/mailboxes/:id/auto-reply',
    onBox((item, session) => {
      boxes = boxes.map((entry) => (entry.id === item.id ? { ...entry, autoReply: null } : entry));
      logBox(session, `Réponse automatique de ${item.address} supprimée`);
      return done();
    }),
  ),
  // « Supprimer la boîte » (10/12/2026): its whole address typed again; simulated, OVH removes it at once.
  http.post(
    '/api/mailboxes/:id/remove',
    onBox(async (item, session, { request }) => {
      if (item.protected) return forbidden();
      if (!item.removable) return HttpResponse.json({ code: item.removing ? 'MAILBOX_REMOVING' : 'HOLDER_ACTIVE' }, { status: 409 });
      const parsed = removeMailboxBody.safeParse(await request.json());
      if (!parsed.success || parsed.data.address !== item.address) return HttpResponse.json({ code: 'INVALID', fields: ['address'] }, { status: 422 });
      boxes = boxes.filter((entry) => entry.id !== item.id);
      logBox(session, `Suppression demandée : ${item.address}`);
      return done();
    }),
  ),
  http.get(
    '/api/ai/journal',
    guarded(canAccessTechnicalSettings, ({ request }, session) => {
      const query = new URL(request.url).searchParams;
      const page = Math.max(1, Number(query.get('page') ?? '1') || 1);
      const size = [25, 50, 100].includes(Number(query.get('size'))) ? Number(query.get('size')) : AI_JOURNAL_PAGE;
      const count = (decision: AiJournalEntry['decision']) => AI_JOURNAL.filter((item) => item.decision === decision).length;
      return HttpResponse.json({
        // The Developer reads no case.
        items: AI_JOURNAL.slice((page - 1) * size, page * size).map((item) => (directs(session.role) ? item : { ...item, caseReference: null })),
        page,
        pageSize: size,
        total: AI_JOURNAL.length,
        last30Days: {
          suggested: AI_JOURNAL.length,
          accepted: count('ACCEPTED'),
          modified: count('MODIFIED'),
          ignored: count('IGNORED'),
          reported: count('REPORTED'),
        },
        monthSpentMicro: 6_400_000,
      });
    }),
  ),
  http.get(
    '/api/ai/journal/export',
    guarded(canAccessTechnicalSettings, ({ request }, session) => {
      // Every line, as the screen shows it to this person: the Developer reads no case.
      const items = AI_JOURNAL.map((item) => (directs(session.role) ? item : { ...item, caseReference: null }));
      audit(session, `Export du journal de l’IA : ${items.length} lignes`);
      return exportResponse(aiJournalBlocks(items), 'journal-ia', request);
    }),
  ),
  http.get(
    '/api/gdpr/requests',
    guarded(keepsRegistry, () => HttpResponse.json({ items: registry })),
  ),
  http.put(
    '/api/gdpr/requests/:id',
    guarded<Info>(keepsRegistry, async ({ params, request }, session) => {
      audit(session, 'Registre RGPD : demande traitée', 'ADMINISTRATIVE');
      const { status } = (await request.json()) as { status: GdprRequest['status'] };
      registry = registry.map((item) => (item.id === params.id ? { ...item, status } : item));
      return done();
    }),
  ),
  http.post(
    '/api/gdpr/requests/:id/export',
    guarded<Info>(keepsRegistry, ({ params }, session) => {
      audit(session, 'Export RGPD des données d’un débiteur', 'ADMINISTRATIVE');
      const item = registry.find((entry) => entry.id === params.id);
      return item
        ? HttpResponse.json({
            fileName: `export-rgpd-${item.id}.json`,
            content: { debtor: item.debtor, case: item.caseId, data: 'Données fictives de démonstration' },
          })
        : notFound();
    }),
  ),
  http.get(
    '/api/gdpr/requests/:id/erasure',
    guarded<Info>(erases, ({ params }) => {
      const item = registry.find((entry) => entry.id === params.id && entry.kind === 'ERASURE');
      return item ? HttpResponse.json(erasureOf(item)) : notFound();
    }),
  ),
  http.post(
    '/api/gdpr/requests/:id/erasure',
    guarded<Info>(erases, async ({ params, request }, session) => {
      const item = registry.find((entry) => entry.id === params.id && entry.kind === 'ERASURE');
      if (!item) return notFound();
      const preview = erasureOf(item);
      if (preview.blockers.length) return HttpResponse.json({ code: 'ERASURE_REFUSED', blockers: preview.blockers }, { status: 409 });
      const { expectedCases, expectedDigest } = (await request.json()) as { expectedCases: number; expectedDigest: string };
      if (expectedCases !== preview.cases || expectedDigest !== preview.digest) return HttpResponse.json({ code: 'CHANGED' }, { status: 409 });
      audit(session, `Données d’un débiteur anonymisées à sa demande : ${preview.cases} dossiers`, 'ADMINISTRATIVE');
      registry = registry.map((entry) => (entry.id === item.id ? { ...entry, debtor: 'Débiteur anonymisé', status: 'ANSWERED' } : entry));
      return done();
    }),
  ),
];
