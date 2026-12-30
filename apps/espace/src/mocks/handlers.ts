import {
  acceptsBody,
  dashboardBlocks,
  dashboardExportQuery,
  hasDelegation,
  isDirectorField,
  isServiceMode,
  legalNoticeOf,
  turnsOn,
  normalizeSignInId,
  staffForgotPasswordBody,
  staffLoginBody,
  PROOF_MINUTES,
  sensitiveAction,
  type Dashboard,
  type SearchResult,
  type Session,
  type ShellData,
  directs,
} from '@legarec/contracts';
import { http, HttpResponse, type HttpHandler } from 'msw';
import { ACCOUNTS, DEMO_PASSWORD } from './accounts';
import dashboardData from './dashboard.json';
import { depositHandlers, depositsWaiting } from './routes/deposits';
import { documentHandlers } from './routes/documents';
import { emailImportHandlers } from './routes/emailImports';
import { letterImportHandlers } from './routes/letterImports';
import { memberOf, steeringHandlers } from './routes/steering';
import { remittanceHandlers } from './routes/remittances';
import { accountingHandlers } from './routes/accounting';
import { enrichmentHandlers } from './routes/enrichment';
import { creditNoteHandlers } from './routes/creditNotes';
import { accountHandlers, BACKUP_CODES } from './routes/account';
import { personalVaultHandlers } from './routes/personalVault';
import { plannedMaintenanceHeaders, settingsHandlers } from './routes/settings';
import { templateHandlers } from './routes/templates';
import { transactionalEmailHandlers } from './routes/transactionalEmails';
import { scenarioHandlers } from './routes/scenarios';
import { callHandlers } from './routes/calls';
import { messageHandlers } from './routes/messages';
import { calledAt, caseHandlers, readable } from './routes/cases';
import { collectionHandlers } from './routes/collection';
import { canSeeCreditor, creditorHandlers } from './routes/creditors';
import { mayRead } from './visibility';
import { audit } from './audit';
import { exportResponse, done, unauthorized } from './http';
import { currentSession, setAccount, state } from './state';

const MAX_FAILURES = 5;

const CREDITORS: ShellData['creditors'] = [
  { id: 'all', name: 'Tous les créanciers', initials: '', count: 248 },
  { id: 'md', name: 'Matériaux Delta', initials: 'MD', siren: '401 228 975', count: 64 },
  { id: 'er', name: 'Énergies Rhône', initials: 'ER', siren: '626 018 154', count: 71 },
  { id: 'mt', name: 'Médiatel', initials: 'MT', siren: '183 016 617', count: 52 },
  { id: 'tl', name: 'TransAlp Leasing', initials: 'TL', siren: '418 609 137', count: 33 },
  { id: 'ch', name: 'Crédit Horizon', initials: 'CH', siren: '199 603 085', count: 28 },
];
const NOTIFICATIONS: ShellData['notifications'] = [
  {
    id: 'n1',
    kind: 'PAYMENT',
    unread: true,
    text: 'Nordis Logistique a versé 12 500 € (promesse tenue)',
    meta: 'Énergies Rhône · il y a 10 min',
    href: '/debiteurs/demo',
  },
  {
    id: 'n2',
    kind: 'MESSAGE',
    unread: true,
    text: 'Julien Ferrand (Bâtiplus SAS) demande un échéancier',
    meta: 'Matériaux Delta · il y a 25 min',
    href: '/e-mails',
  },
  {
    id: 'n3',
    kind: 'DEADLINE',
    unread: true,
    text: 'Le délai de mise en demeure de Charpentes Bellet expire dans 9 jours',
    meta: 'Contentieux · il y a 1 h',
    href: '/contentieux',
  },
  {
    id: 'n4',
    kind: 'CREDITOR',
    unread: true,
    text: 'Matériaux Delta a validé l’échéancier de 8 mois pour Bâtiplus SAS',
    meta: 'Accord créancier · il y a 2 h',
    href: '/echeanciers',
  },
  { id: 'n5', kind: 'MESSAGE', unread: false, text: 'E-mail non remis à Garage Valmont : adresse invalide', meta: 'TransAlp Leasing · hier', href: '/e-mails' },
  { id: 'n6', kind: 'SYSTEM', unread: false, text: 'Import terminé : 96 nouvelles factures pour Médiatel', meta: 'Import · hier', href: '/creanciers/demo' },
  {
    id: 'n7',
    kind: 'PAYMENT',
    unread: false,
    text: 'Échéance impayée : Transports Lemaire (5 250 €)',
    meta: 'TransAlp Leasing · 19 nov.',
    href: '/echeanciers',
  },
];
/** The dashboard as each role reads it: the list and its export. */
function dashboardOf(session: Session): Dashboard {
  const base = dashboardData as Dashboard;
  const priorities = base.priorities.map((item) => ({ ...item, done: state.priorities.get(item.id) ?? item.done }));
  if (session.role === 'CLAIMS_OFFICER')
    return {
      ...base,
      scope: 'PERSONAL',
      depositsWaiting: null,
      outstanding: 31240000,
      debtors: 62,
      invoices: 418,
      overdue30: 9870000,
      priorities: priorities.filter((item) => mayRead(session, `${item.title} ${item.meta}`)),
      topDebtors: base.topDebtors.filter((item) => mayRead(session, item.name)),
      creditors: base.creditors.filter((item) => canSeeCreditor(session, item.id)),
      team: [],
      feed: base.feed.filter((item) => mayRead(session, item.text)),
    };
  return { ...base, scope: directs(session.role) ? 'GLOBAL' : 'TEAM', depositsWaiting: depositsWaiting(), priorities };
}

const searchIndex = (session: NonNullable<ReturnType<typeof currentSession>>): SearchResult[] => [
  ...readable(session).map((item): SearchResult => ({
    id: `d:${item.id}`,
    kind: 'DEBTOR',
    title: item.name,
    sub: `${item.identifier} · ${item.creditor} · ${item.statusLabel}`,
    href: `/debiteurs/${item.id}`,
    initials: item.name.slice(0, 2).toUpperCase(),
  })),
  ...CREDITORS.filter((item) => item.id !== 'all' && canSeeCreditor(session, item.id)).map((item): SearchResult => ({
    id: `c:${item.id}`,
    kind: 'CREDITOR',
    title: item.name,
    sub: `SIREN ${item.siren} · ${item.count} débiteurs`,
    href: `/creanciers/${item.id}`,
    initials: item.initials,
  })),
];
const normalize = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');

/** Five wrong codes close the sign-in under way. */
const wrongCode = () => {
  if (!state.pending) return unauthorized();
  state.wrongCodes += 1;
  if (state.wrongCodes < MAX_FAILURES) return HttpResponse.json({ code: 'INVALID_CODE', attemptsLeft: MAX_FAILURES - state.wrongCodes }, { status: 401 });
  state.pending = null;
  return HttpResponse.json({ code: 'LOCKED' }, { status: 423 });
};

/** What the API would refuse is refused here too: every body matches its contract. */
/** Locked (12/12/2026): the API answers the session, « unlock » and « logout » only; 423 to all the rest. */
const OPEN_WHEN_LOCKED = new Set(['/auth/session', '/auth/unlock', '/auth/logout']);
const checkLock = http.all('/api/*', ({ request }) =>
  state.locked && !OPEN_WHEN_LOCKED.has(new URL(request.url).pathname.replace('/api', ''))
    ? HttpResponse.json({ code: 'LOCKED', session: 'LOCKED' }, { status: 423 })
    : undefined,
);

const checkBody = http.all('/api/*', async ({ request }) => {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return undefined;
  const path = new URL(request.url).pathname.replace('/api', '');
  return acceptsBody('staff', request.method, path, await request.clone().text()) ? undefined : HttpResponse.json({ code: 'INVALID' }, { status: 422 });
});

/** Before what matters most, as the API: a role that may not do it is refused first. */
const checkProof = http.all('/api/*', async ({ request }) => {
  const session = currentSession();
  const path = new URL(request.url).pathname.replace('/api', '');
  const action = sensitiveAction(request.method, path);
  if (!session || !action || Date.now() - state.provedAt <= PROOF_MINUTES * 60_000) return undefined;
  // A service put in production in Paramètres techniques asks for the proof too (07/12/2026), of whoever may change them.
  let serviceOn = false;
  if (action === 'PUT /settings/:scope/:id') {
    const sent = (await request.clone().json()) as Record<string, string | boolean>;
    const id = path.split('/').at(-1) ?? '';
    serviceOn = path.includes('/techniques/') && Object.entries(sent).some(([field, value]) => isServiceMode(id, field) && turnsOn(value));
    if (!serviceOn && !Object.keys(sent).some((field) => isDirectorField(id, field))) return undefined;
  }
  const mayDo =
    directs(session.role) ||
    (serviceOn && hasDelegation(session, 'TECHNICAL')) ||
    action.includes('/account/') ||
    (action.includes('/secrets') || action.includes('/mailboxes')
      ? hasDelegation(session, 'TECHNICAL')
      : action.includes('/delegations') || action.includes('/settings')
        ? false
        : action.includes('/creditors')
          ? session.role === 'COLLECTION_MANAGER' && hasDelegation(session, 'ADMINISTRATIVE')
          : session.role !== 'CLAIMS_OFFICER');
  return mayDo ? HttpResponse.json({ code: 'PROOF_REQUIRED' }, { status: 403 }) : undefined;
});

/**
 * Links that no longer work, as the API answers them (13/12/2026): « expire » tells nothing, as a link the API does not know;
 * « remplace » and « utilise » tell why.
 */
const GONE: Record<string, string | undefined> = { expire: undefined, remplace: 'REPLACED', utilise: 'USED' };
const gone = (token: unknown) =>
  typeof token === 'string' && Object.hasOwn(GONE, token)
    ? HttpResponse.json({ code: 'EXPIRED', ...(GONE[token] ? { reason: GONE[token] } : {}) }, { status: 410 })
    : undefined;

export const handlers: HttpHandler[] = [
  checkLock,
  checkBody,
  checkProof,
  http.get('/api/auth/proof', () => {
    const session = currentSession();
    return session ? HttpResponse.json({ methods: session.twoFactorEnabled ? ['TOTP', 'WEBAUTHN'] : ['PASSWORD'] }) : unauthorized();
  }),
  http.post('/api/auth/proof/webauthn', () =>
    currentSession() ? HttpResponse.json({ challenge: 'ZGVtby1jaGFsbGVuZ2U', rpId: 'localhost', allowCredentials: [], timeout: 60000 }) : unauthorized(),
  ),
  http.post('/api/auth/proof', async ({ request }) => {
    const session = currentSession();
    if (!session) return unauthorized();
    const given = (await request.json()) as { method: string; code?: string; password?: string };
    if ((given.method === 'PASSWORD') === session.twoFactorEnabled) return HttpResponse.json({ code: 'INVALID', fields: ['method'] }, { status: 422 });
    if (state.wrongProofs >= MAX_FAILURES) return HttpResponse.json({ code: 'LOCKED', closed: false }, { status: 423 });
    const accepted =
      given.method === 'PASSWORD'
        ? given.password === DEMO_PASSWORD
        : given.method === 'WEBAUTHN' || (given.method === 'BACKUP_CODE' ? given.code?.replace(/\D/gu, '') === '48217730' : given.code === '123456');
    if (accepted) {
      state.provedAt = Date.now();
      state.wrongProofs = 0;
      return done();
    }
    state.wrongProofs += 1;
    if (state.wrongProofs < MAX_FAILURES) return HttpResponse.json({ code: 'INVALID_PROOF', attemptsLeft: MAX_FAILURES - state.wrongProofs }, { status: 422 });
    setAccount('none');
    return HttpResponse.json({ code: 'LOCKED', closed: true }, { status: 423 });
  }),
  ...documentHandlers,
  ...letterImportHandlers,
  ...emailImportHandlers,
  ...depositHandlers,
  ...settingsHandlers,
  ...templateHandlers,
  ...transactionalEmailHandlers,
  ...scenarioHandlers,
  ...accountHandlers,
  ...personalVaultHandlers,
  ...steeringHandlers,
  ...remittanceHandlers,
  ...accountingHandlers,
  ...enrichmentHandlers,
  ...creditNoteHandlers,
  ...callHandlers,
  ...messageHandlers,
  ...caseHandlers,
  ...collectionHandlers,
  ...creditorHandlers,
  http.get('/api/auth/session', () => {
    const session = currentSession();
    if (session && state.locked)
      return HttpResponse.json({ locked: true, firstName: session.firstName, initials: `${session.firstName[0]}${session.lastName[0]}`.toUpperCase() });
    return session ? HttpResponse.json(session) : unauthorized();
  }),
  // Lock screen (12/12/2026), as the API: without a code, 409 and the espace signs out instead.
  http.post('/api/auth/lock', () => {
    const session = currentSession();
    if (!session) return unauthorized();
    if (!state.unlockCodes.has(session.userId)) return HttpResponse.json({ code: 'NO_UNLOCK_CODE' }, { status: 409 });
    state.locked = true;
    return done();
  }),
  http.post('/api/auth/unlock', async ({ request }) => {
    const session = currentSession();
    if (!session) return unauthorized();
    if (!state.locked) return HttpResponse.json({ code: 'NOT_LOCKED' }, { status: 409 });
    const { code } = (await request.json()) as { code: string };
    if (code === state.unlockCodes.get(session.userId)) {
      state.locked = false;
      state.wrongUnlocks = 0;
      return done();
    }
    state.wrongUnlocks += 1;
    if (state.wrongUnlocks < MAX_FAILURES) return HttpResponse.json({ code: 'INVALID_CODE', attemptsLeft: MAX_FAILURES - state.wrongUnlocks }, { status: 422 });
    setAccount('none');
    return HttpResponse.json({ code: 'LOCKED', closed: true }, { status: 423 });
  }),
  http.put('/api/auth/preferences', async ({ request }) => {
    const session = currentSession();
    if (!session) return unauthorized();
    // As the API: what the page leaves out (the menu, for a page loaded before) stays as it was.
    const chosen = (await request.json()) as Partial<Session['preferences']>;
    state.preferences.set(session.userId, {
      ...session.preferences,
      ...chosen,
      displayChosen: session.preferences.displayChosen || chosen.display !== undefined,
    });
    return done();
  }),
  http.post('/api/auth/login', async ({ request }) => {
    // As the API: « Identifiant », prénom.nom or the address (19/12/2026), compared once normalized; the failures counted on the
    // address of the account, whatever was typed.
    const parsed = staffLoginBody.safeParse(await request.json());
    if (!parsed.success) return HttpResponse.json({ code: 'INVALID', fields: ['identifier'] }, { status: 422 });
    const body = parsed.data;
    const typed = normalizeSignInId(body.identifier);
    const staff = ACCOUNTS.find((item) => item.email === typed || item.login === typed);
    const creditor = typed === 'c.besson@materiauxdelta.example';
    const email = staff?.email ?? typed;
    const failures = state.failures.get(email) ?? 0;
    if (failures >= MAX_FAILURES) return HttpResponse.json({ code: 'LOCKED' }, { status: 423 });
    if (body.password !== DEMO_PASSWORD || (!staff && !creditor)) {
      state.failures.set(email, failures + 1);
      return failures + 1 >= MAX_FAILURES
        ? HttpResponse.json({ code: 'LOCKED' }, { status: 423 })
        : HttpResponse.json({ code: 'INVALID_CREDENTIALS', attemptsLeft: MAX_FAILURES - failures - 1 }, { status: 401 });
    }
    state.failures.delete(email);
    if (creditor) return HttpResponse.json({ status: 'WRONG_PORTAL', portal: 'partenaires', url: 'https://partenaires.legarec.fr' });
    const member = memberOf(email);
    if (staff && (staff.twoFactorEnabled || member?.twoFactorRequired)) {
      state.pending = staff.userId;
      state.setUp = member?.twoFactor === true || staff.twoFactorEnabled;
      return HttpResponse.json(state.setUp ? { status: 'TWO_FACTOR', methods: ['TOTP', 'WEBAUTHN'] } : { status: 'SETUP_REQUIRED' });
    }
    setAccount(staff?.userId ?? null);
    return HttpResponse.json({ status: 'OK', session: currentSession() });
  }),
  http.post('/api/auth/two-factor', async ({ request }) => {
    const { method, code } = (await request.json()) as { method: string; code?: string };
    const accepted = method === 'WEBAUTHN' || (method === 'BACKUP_CODE' ? code === '4821-7730' : code === '123456');
    if (!state.pending || !accepted) return wrongCode();
    setAccount(state.pending);
    state.pending = null;
    state.wrongCodes = 0;
    return HttpResponse.json({ status: 'OK', session: currentSession() });
  }),
  http.post('/api/auth/setup/totp', () =>
    state.pending && !state.setUp
      ? HttpResponse.json({ uri: 'otpauth://totp/Legarec:demo?secret=DEMODEMODEMODEMO&issuer=Legarec', key: 'DEMO DEMO DEMO DEMO' })
      : unauthorized(),
  ),
  http.post('/api/auth/setup/totp/verify', async ({ request }) => {
    const { code } = (await request.json()) as { code: string };
    if (!state.pending || state.setUp) return unauthorized();
    if (code !== '123456') return wrongCode();
    setAccount(state.pending);
    state.pending = null;
    return HttpResponse.json({ backupCodes: BACKUP_CODES, session: currentSession() });
  }),
  http.post('/api/auth/two-factor/webauthn', () =>
    state.pending ? HttpResponse.json({ challenge: 'ZGVtby1jaGFsbGVuZ2U', rpId: 'localhost', allowCredentials: [], timeout: 60000 }) : unauthorized(),
  ),
  http.post('/api/auth/logout', () => {
    setAccount('none');
    return done();
  }),
  // The same answer, whoever is asked for; refused as the API refuses it.
  http.post('/api/auth/forgot-password', async ({ request }) =>
    staffForgotPasswordBody.safeParse(await request.json()).success ? done() : HttpResponse.json({ code: 'INVALID', fields: ['identifier'] }, { status: 422 }),
  ),
  http.get(
    '/api/auth/reset/:token',
    ({ params }) => gone(params.token) ?? HttpResponse.json({ email: 'cl@legarec.fr', firstName: 'Camille', twoFactorRequired: false }),
  ),
  http.post('/api/auth/reset/:token', () => done()),
  http.get(
    '/api/auth/invitation/:token',
    ({ params }) =>
      gone(params.token) ??
      HttpResponse.json({ email: 'nk@legarec.fr', firstName: 'Nadia', invitedBy: 'Camille Laurent', role: 'CLAIMS_OFFICER', twoFactorRequired: false }),
  ),
  http.post('/api/auth/invitation/:token/password', () => HttpResponse.json({ totpKey: 'DEMO DEMO DEMO DEMO' })),
  http.post('/api/auth/invitation/:token/totp', async ({ request }) =>
    ((await request.json()) as { code: string }).code === '123456'
      ? HttpResponse.json({ backupCodes: BACKUP_CODES })
      : HttpResponse.json({ code: 'INVALID_CODE' }, { status: 401 }),
  ),
  http.get('/api/shell', () => {
    const session = currentSession();
    if (!session) return unauthorized();
    // As the API: among the last cases opened, those still readable, in their order.
    const index = searchIndex(session);
    const recentCases = (state.recentCases.get(session.userId) ?? []).flatMap((id) => index.filter((hit) => hit.id === `d:${id}`));
    return HttpResponse.json(
      {
        creditors: CREDITORS.filter((item) => item.id === 'all' || canSeeCreditor(session, item.id)),
        counts: { teamOnline: 3, remindersToday: 7, litigationUrgent: 2, callQueue: 24, unreadEmails: 12, unreadSms: 3 },
        notifications: NOTIFICATIONS.filter((item) => mayRead(session, item.text)).map((item) => ({
          ...item,
          unread: item.unread && !state.readNotifications.has(item.id),
        })),
        recentCases,
      } satisfies ShellData,
      { headers: plannedMaintenanceHeaders() },
    );
  }),
  http.post('/api/notifications/read', async ({ request }) => {
    if (!currentSession()) return unauthorized();
    for (const id of ((await request.json()) as { ids: string[] }).ids) state.readNotifications.add(id);
    return done();
  }),
  http.get('/api/legal-notice', () => HttpResponse.json(legalNoticeOf({}))),
  http.post('/api/search', async ({ request }) => {
    const session = currentSession();
    if (!session) return unauthorized();
    const typed = ((await request.json()) as { query: string }).query;
    const query = normalize(typed);
    const callers = new Set(readable(session).flatMap((item) => (calledAt(session, item, typed) ? [`d:${item.id}`] : [])));
    const digits = query.replace(/\s/g, '');
    const visible = searchIndex(session);
    return HttpResponse.json(
      visible.filter((item) => {
        const text = normalize(`${item.title} ${item.sub}`);
        // As the API: every word typed, in any order (19/12/2026).
        return (
          query.split(/\s+/u).every((word) => text.includes(word)) ||
          (/^\d{3,}$/.test(digits) && text.replace(/\s/g, '').includes(digits)) ||
          callers.has(item.id)
        );
      }),
    );
  }),
  http.get('/api/dashboard', () => {
    const session = currentSession();
    if (!session) return unauthorized();
    return HttpResponse.json(dashboardOf(session));
  }),
  http.get('/api/dashboard/export', ({ request }) => {
    const session = currentSession();
    if (!session) return unauthorized();
    const { period } = dashboardExportQuery.parse(Object.fromEntries(new URL(request.url).searchParams));
    audit(session, 'Export du tableau de bord');
    return exportResponse(dashboardBlocks(dashboardOf(session), period), 'tableau-de-bord', request);
  }),
  http.put('/api/dashboard/priorities/:id', async ({ params, request }) => {
    if (!currentSession()) return unauthorized();
    state.priorities.set(String(params.id), ((await request.json()) as { done: boolean }).done);
    return done();
  }),
];
