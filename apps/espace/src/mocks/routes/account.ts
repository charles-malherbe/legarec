import {
  type MailSignature,
  DELEGATION_LABELS,
  NOTIFICATION_KINDS,
  phoneText,
  profileForm,
  pushDeviceForm,
  ROLE_LABELS,
  ownRoleBody,
  unlockCodeBody,
  type AccountData,
  type Delegation,
  type ServicesStatus,
  type Session,
  directs,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, forbidden, guarded, notFound } from '../http';
import { ALL_DELEGATIONS, currentSession, settingReads, state, type DelegationSlot } from '../state';

type Info = { request: Request; params: Record<string, unknown> };
const staff = (session: Session) => session.role !== 'CREDITOR';
const seed = (session: Session): AccountData => ({
  signature: [],
  absence: { substituteId: '', from: '', to: '', autoReply: false },
  substitutes: [
    { id: 'hb', name: 'Hugo Benali' },
    { id: 'sm', name: 'Sarah Morel' },
    { id: 'tg', name: 'Thomas Giraud' },
  ].filter((item) => item.id !== session.userId),
  passwordChangedOn: '2026-09-02',
  twoFactor: session.twoFactorEnabled
    ? { enabled: true, method: 'TOTP', mandatory: session.role === 'DEVELOPER', since: '2026-01-14' }
    : { enabled: false, method: null, mandatory: session.role === 'DEVELOPER', since: null },
  sessions: [
    { id: 's1', device: 'Chrome · Windows', meta: 'Paris · actuellement', mobile: false, current: true },
    { id: 's2', device: 'Navigateur mobile · iPhone', meta: 'Paris · il y a 2 h', mobile: true, current: false },
    { id: 's3', device: 'Edge · Windows (poste accueil)', meta: 'Paris · 18 nov. 2026', mobile: false, current: false },
  ],
  notifications: NOTIFICATION_KINDS.map((kind) => ({ ...kind })),
  dailySummary: true,
  quietHours: true,
  personalMobile: '',
  unlockCode: state.unlockCodes.has(session.userId) ? { set: true, since: '2026-12-12' } : { set: false, since: null },
});
const KINDS: Record<string, Delegation> = { technical: 'TECHNICAL', administrative: 'ADMINISTRATIVE' };
const accounts = new Map<string, AccountData>();
export const resetAccounts = () => {
  accounts.clear();
  state.delegations = [...ALL_DELEGATIONS];
};
/** As the API: the personal mobile told to the Directors and the Responsable du recouvrement, and to each about themself. */
export const personalMobileOf = (userId: string, viewer: Session) =>
  viewer.userId === userId || viewer.role === 'DIRECTOR' || viewer.role === 'COLLECTION_MANAGER' ? accounts.get(userId)?.personalMobile || null : null;
const own = (session: Session) => {
  const item = accounts.get(session.userId) ?? seed(session);
  accounts.set(session.userId, item);
  return item;
};
/** Backup codes come with the first factor only. */
const enabled = (session: Session, method: 'TOTP' | 'WEBAUTHN') => {
  const first = !own(session).twoFactor.enabled;
  own(session).twoFactor = { ...own(session).twoFactor, enabled: true, method, since: '2026-11-24' };
  return { backupCodes: first ? BACKUP_CODES : [] };
};
export const BACKUP_CODES = ['4821-7730', '1093-5562', '7740-2218', '3365-9014', '6628-1047', '9950-3381', '2074-8816', '5517-4493'];

/**
 * « État des services » as the simulations say it: a mailbox no longer read,
 * so that the demo shows an incident first (13/12/2026).
 */
const SERVICES_STATUS: ServicesStatus['services'] = [
  { id: 'APP', state: 'OPERATIONAL', reason: null },
  { id: 'EMAILS', state: 'OPERATIONAL', reason: null },
  { id: 'MAILBOXES', state: 'INCIDENT', reason: 'MAILBOX_NOT_READ' },
  { id: 'SMS', state: 'OPERATIONAL', reason: null },
  { id: 'TELEPHONY', state: 'OPERATIONAL', reason: null },
  { id: 'LETTERS', state: 'OPERATIONAL', reason: null },
  { id: 'AI', state: 'OPERATIONAL', reason: null },
  { id: 'ANTIVIRUS', state: 'OPERATIONAL', reason: null },
];

export const accountHandlers = [
  http.get(
    '/api/account',
    guarded(staff, (_info, session) => {
      const data = own(session);
      const signature = [`${session.firstName} ${session.lastName}`, ROLE_LABELS[session.role], session.email];
      return HttpResponse.json({
        ...data,
        signature,
        // All of them concern cases.
        notifications: session.role === 'DEVELOPER' ? [] : data.notifications,
      });
    }),
  ),
  http.get(
    '/api/account/signature',
    guarded(staff, (_info, session) =>
      HttpResponse.json({
        name: `${session.firstName} ${session.lastName.toUpperCase()}`,
        role: ROLE_LABELS[session.role],
        address: session.email,
        extension: session.extension,
        phone: '01 87 88 02 98',
        phoneHref: '+33187880298',
        firmAddress: '[ADRESSE DU CABINET]',
      } satisfies MailSignature),
    ),
  ),
  http.put(
    '/api/account/profile',
    guarded<Info>(staff, async ({ request }, session) => {
      const parsed = profileForm.safeParse(await request.json());
      if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: parsed.error.issues.map((issue) => String(issue.path[0])) }, { status: 422 });
      const { personalMobile } = parsed.data;
      // As the API: « 06 12 34 56 78 », or nothing (11/12/2026).
      own(session).personalMobile = personalMobile === '' ? '' : phoneText(personalMobile);
      return done();
    }),
  ),
  http.put(
    '/api/account/absence',
    guarded<Info>(staff, async ({ request }, session) => {
      own(session).absence = (await request.json()) as AccountData['absence'];
      return done();
    }),
  ),
  http.put(
    '/api/account/notifications',
    guarded<Info>(staff, async ({ request }, session) => {
      Object.assign(own(session), (await request.json()) as Partial<AccountData>);
      return done();
    }),
  ),
  // « Sur ce téléphone », in the phone application alone: nothing is ever sent from here.
  http.put(
    '/api/account/push',
    guarded<Info>(staff, async ({ request }) =>
      pushDeviceForm.safeParse(await request.json()).success ? done() : HttpResponse.json({ code: 'INVALID', fields: ['token'] }, { status: 422 }),
    ),
  ),
  http.delete(
    '/api/account/push',
    guarded(staff, () => done()),
  ),
  http.put(
    '/api/account/password',
    guarded<Info>(staff, async ({ request }, session) => {
      const { current } = (await request.json()) as { current: string };
      if (current === 'mauvais') return HttpResponse.json({ code: 'INVALID_CREDENTIALS' }, { status: 422 });
      own(session).passwordChangedOn = '2026-11-24';
      return done();
    }),
  ),
  // « Changer mon rôle » (17/12/2026), as the API: the Director alone; the demonstration has a single Director, who stays one,
  // and a Responsable du recouvrement already.
  http.put(
    '/api/account/role',
    guarded<Info>(staff, async ({ request }, session) => {
      if (session.role !== 'DIRECTOR') return forbidden();
      const given = ownRoleBody.safeParse(await request.json());
      if (!given.success) return HttpResponse.json({ code: 'INVALID', fields: ['role'] }, { status: 422 });
      if (given.data.role === 'COLLECTION_MANAGER') return HttpResponse.json({ code: 'ROLE_TAKEN' }, { status: 409 });
      return HttpResponse.json({ code: 'LAST_DIRECTOR' }, { status: 409 });
    }),
  ),
  // Code of the lock screen (12/12/2026), as the API: the easy ones are refused.
  http.put(
    '/api/account/unlock-code',
    guarded<Info>(staff, async ({ request }, session) => {
      const given = unlockCodeBody.safeParse(await request.json());
      if (!given.success) return HttpResponse.json({ code: 'INVALID', fields: ['code'] }, { status: 422 });
      own(session).unlockCode = { set: true, since: '2026-12-12' };
      state.unlockCodes.set(session.userId, given.data.code);
      return done();
    }),
  ),
  http.delete(
    '/api/account/unlock-code',
    guarded(staff, (_info, session) => {
      own(session).unlockCode = { set: false, since: null };
      state.unlockCodes.delete(session.userId);
      return done();
    }),
  ),
  http.post(
    '/api/account/two-factor/totp',
    guarded(staff, () => HttpResponse.json({ uri: 'otpauth://totp/Legarec:demo?secret=DEMODEMODEMODEMO&issuer=Legarec', key: 'DEMO DEMO DEMO DEMO' })),
  ),
  http.post(
    '/api/account/two-factor/totp/verify',
    guarded<Info>(staff, async ({ request }, session) => {
      const { code } = (await request.json()) as { code: string };
      if (code !== '123456') return HttpResponse.json({ code: 'INVALID_CODE' }, { status: 422 });
      return HttpResponse.json(enabled(session, 'TOTP'));
    }),
  ),
  http.post(
    '/api/account/two-factor/webauthn',
    guarded(staff, (_info, session) =>
      HttpResponse.json({
        challenge: 'ZGVtby1jaGFsbGVuZ2U',
        rp: { name: 'Legarec', id: 'localhost' },
        user: { id: 'ZGVtbw', name: session.userId, displayName: 'Compte Legarec' },
        pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
        timeout: 60000,
      }),
    ),
  ),
  http.post(
    '/api/account/two-factor/webauthn/verify',
    guarded(staff, (_info, session) => {
      return HttpResponse.json(enabled(session, 'WEBAUTHN'));
    }),
  ),
  http.delete(
    '/api/account/two-factor',
    guarded(staff, (_info, session) => {
      // Mandatory for the Developer: never turned off.
      if (session.role === 'DEVELOPER') return forbidden();
      own(session).twoFactor = { enabled: false, method: null, mandatory: false, since: null };
      return done();
    }),
  ),
  http.delete(
    '/api/account/sessions/:id',
    guarded<Info>(staff, ({ params }, session) => {
      const data = own(session);
      const target = data.sessions.find((item) => item.id === params.id);
      if (!target) return notFound();
      if (target.current) return forbidden();
      data.sessions = data.sessions.filter((item) => item !== target);
      return done();
    }),
  ),
  http.delete(
    '/api/account/sessions',
    guarded(staff, (_info, session) => {
      const data = own(session);
      data.sessions = data.sessions.filter((item) => item.current);
      return done();
    }),
  ),
  // Only the Director or the Developer gives or withdraws a delegation: a delegate can never take one.
  http.put(
    '/api/delegations/:holder/:kind',
    guarded<Info>(
      (session) => directs(session.role),
      async ({ params, request }, session) => {
        const { active } = (await request.json()) as { active: boolean };
        const slot = `${String(params.holder)}/${String(params.kind)}`;
        const kind = Object.hasOwn(KINDS, String(params.kind)) ? KINDS[String(params.kind)] : undefined;
        if (!kind || !(ALL_DELEGATIONS as readonly string[]).includes(slot)) return notFound();
        const known = slot as DelegationSlot;
        audit(session, `Délégation ${DELEGATION_LABELS[kind]} ${active ? 'redonnée' : 'retirée'}`);
        state.delegations = active ? [...new Set([...state.delegations, known])] : state.delegations.filter((item) => item !== known);
        return done();
      },
    ),
  ),
  http.get(
    '/api/delegations',
    guarded(
      (session) => directs(session.role),
      () =>
        HttpResponse.json({
          manager: { name: 'Camille Laurent', administrative: state.delegations.includes('manager/administrative') },
        }),
    ),
  ),
  http.post('/api/support-tickets', () => (currentSession() ? HttpResponse.json({ number: '2026-1184' }) : new HttpResponse(null, { status: 401 }))),
  // « État des services » of the help page (13/12/2026): every member of the team.
  http.get(
    '/api/services-status',
    guarded(
      (session) => session.role !== 'CREDITOR',
      () =>
        HttpResponse.json({
          checkedAt: new Date().toISOString(),
          // As the API: with the licence of 4 extensions (19/12/2026), neither keys nor address are looked at.
          services: SERVICES_STATUS.map((item) =>
            item.id === 'TELEPHONY' && !settingReads.tcxApi() ? { id: item.id, state: 'OPERATIONAL' as const, reason: 'NO_API_LICENCE' as const } : item,
          ),
        } satisfies ServicesStatus),
    ),
  ),
];
