import {
  caseDetail,
  companyName,
  creditorDetail,
  fullName,
  personName,
  firmGroups,
  holdsDelegation,
  technicalGroups,
  ROLE_LABELS,
  searchHit,
  shellData,
  type Notification,
  directs,
} from '@legarec/contracts';
import { lockSession, signOut } from '@legarec/platform';
import {
  AnnonceDePage,
  BandeauMaintenance,
  ChargementDePage,
  useAffichageProfil,
  useIdle,
  SessionExpiry,
  Sidebar,
  Topbar,
  type SidebarGroup,
  type Tone,
  type TopbarProps,
  useConfirm,
  useDebouncedValue,
} from '@legarec/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { canOpen, delegationFor } from './access';
import { api } from './api';
import { useCreditorScope } from './creditorScope';
import { useApi } from './data';
import { pending, ready } from './features';
import { loadOtherPages } from './lazyPage';

import { SESSION_KEY, useCurrentUser, useUpdatePreferences } from './session';
import { useNewNotifications } from './useNewNotifications';
import { AccessDenied } from '../features/error/ErrorPage';
import { IncomingCall } from '../features/calls/IncomingCall';
import css from './Shell.module.css';

/** The counters of the menu and the notifications, read again while the tab is in front (11/12/2026). */
const SHELL_EVERY = 60_000;
const NOTIFICATION: Record<Notification['kind'], { symbol: string; tone: Tone }> = {
  PAYMENT: { symbol: '€', tone: 'success' },
  MESSAGE: { symbol: '@', tone: 'info' },
  DEADLINE: { symbol: '!', tone: 'danger' },
  CREDITOR: { symbol: 'M', tone: 'marine' },
  SYSTEM: { symbol: 'i', tone: 'neutral' },
};
const GO_TO: Record<string, string> = {
  d: '/',
  b: '/debiteurs',
  c: '/creanciers',
  e: '/echeanciers',
  r: '/relances',
  a: '/appels',
  m: '/e-mails',
  s: '/sms',
  j: '/contentieux',
  t: '/equipe',
  o: '/documents',
  p: '/parametres',
  h: '/aide',
};
const GO_TO_LISTED = [
  ['Tableau de bord', 'd'],
  ['Débiteurs', 'b'],
  ['Échéanciers', 'e'],
  ['Relances', 'r'],
  ['Appels', 'a'],
  ['E-mails', 'm'],
  ['SMS', 's'],
  ['Contentieux', 'j'],
  ['Équipe', 't'],
  ['Paramètres', 'p'],
] as const;
/** The keys of a part not ready lead to its « Bientôt disponible » page, and say so in the list. */
const keyGroups = (): TopbarProps['keyGroups'] => [
  {
    label: 'Partout',
    items: [
      { label: 'Rechercher', keys: ['/'] },
      { label: 'Rechercher (alternative)', keys: ['Ctrl', 'K'] },
      { label: 'Notifications', keys: ['Maj', 'N'] },
      { label: 'Afficher cette aide', keys: ['?'] },
      { label: 'Fermer un menu ou une fenêtre', keys: ['Échap'] },
    ],
  },
  {
    label: 'Aller à',
    items: GO_TO_LISTED.map(([label, key]) => ({ label: pending(GO_TO[key] ?? '/') ? `${label} (bientôt)` : label, keys: ['G', key.toUpperCase()] })),
  },
  {
    label: 'Dans une page',
    items: [
      { label: 'Action principale (bouton bleu)', keys: ['N'] },
      { label: 'Rechercher dans la liste', keys: ['F'] },
      { label: 'Choisir l’onglet 1 à 9', keys: ['1…9'] },
      { label: 'Valider une fenêtre de confirmation', keys: ['Entrée'] },
    ],
  },
  // Those of the calls page and of an incoming call: none without the telephony.
  ...(ready('calls')
    ? [
        {
          label: 'Téléphone',
          items: [
            { label: 'Décrocher un appel entrant', keys: ['D'] },
            { label: 'Refuser un appel entrant', keys: ['X'] },
            { label: 'Couper / réactiver le micro', keys: ['M'] },
            { label: 'Raccrocher', keys: ['H'] },
            { label: 'Qualifier : choisir un résultat', keys: ['1…8'] },
            { label: 'Enregistrer la qualification', keys: ['Ctrl', 'Entrée'] },
          ],
        },
      ]
    : []),
];
/** `action`: what the search offers too, a page of its own. `group`: as in the menu, in its order (19/12/2026). */
const CREATE: { group: string; label: string; action?: string; href: string; icon: TopbarProps['createItems'][number]['icon']; key: string }[] = [
  { group: 'Portefeuille', label: 'Débiteur', action: 'Nouveau débiteur', href: '/debiteurs/nouveau', icon: 'users', key: 'D' },
  { group: 'Portefeuille', label: 'Créancier', action: 'Nouveau créancier', href: '/creanciers/nouveau', icon: 'building', key: 'M' },
  { group: 'Portefeuille', label: 'Import de factures', action: 'Importer des factures', href: '/debiteurs/import', icon: 'upload', key: 'I' },
  { group: 'Recouvrement', label: 'Relance planifiée', href: '/relances', icon: 'agenda', key: 'R' },
  { group: 'Recouvrement', label: 'Échéancier', href: '/echeanciers', icon: 'plan', key: 'E' },
  { group: 'Communication', label: 'Courrier', href: '/documents/rediger', icon: 'newdoc', key: 'C' },
];
const PAGES: [string, string][] = [
  ['/', 'Tableau de bord'],
  ['/debiteurs', 'Débiteurs'],
  ['/creanciers', 'Créanciers'],
  ['/relances', 'Relances'],
  ['/echeanciers', 'Échéanciers'],
  ['/contentieux', 'Contentieux'],
  ['/facturation/reversements', 'Reversements'],
  ['/facturation', 'Facturation'],
  ['/comptabilite', 'Comptabilité'],
  ['/enrichissement', 'Enrichissement'],
  ['/equipe', 'Équipe'],
  ['/rapports', 'Rapports'],
  ['/appels', 'Appels'],
  ['/e-mails', 'E-mails'],
  ['/sms', 'SMS'],
  ['/documents', 'Tous les documents'],
  ['/documents/rediger', 'Rédiger un courrier'],
  ['/documents/courriers', 'Suivi des courriers'],
  ['/aide', 'Centre d’aide'],
  ['/parametres', 'Paramètres du cabinet'],
  ['/parametres/techniques', 'Paramètres techniques'],
  ['/notifications', 'Notifications'],
  ['/compte', 'Mon compte'],
];
const GROUP_LABEL = { DEBTOR: 'Débiteurs', CREDITOR: 'Créanciers', INVOICE: 'Factures' } as const;
/** The mark of each result in the search: its colour, or its icon (13/12/2026). */
const HIT_KIND = { DEBTOR: 'debtor', CREDITOR: 'creditor', INVOICE: 'invoice' } as const;
const TRAILS: [string, { label: string; href?: string }[]][] = [
  ['/rapports', [{ label: 'Rapports' }]],
  ['/notifications', [{ label: 'Compte' }, { label: 'Notifications' }]],
  ['/equipe', [{ label: 'Rapports', href: '/rapports' }, { label: 'Équipe' }]],
  ['/facturation/reversements', [{ label: 'Finances' }, { label: 'Reversements' }]],
  ['/facturation', [{ label: 'Finances' }, { label: 'Facturation' }]],
  ['/comptabilite', [{ label: 'Finances' }, { label: 'Comptabilité' }]],
  ['/enrichissement', [{ label: 'Portefeuille' }, { label: 'Enrichissement' }]],
  ['/creanciers/nouveau', [{ label: 'Portefeuille' }, { label: 'Créanciers', href: '/creanciers' }, { label: 'Nouveau créancier' }]],
  ['/creanciers/', [{ label: 'Portefeuille' }, { label: 'Créanciers', href: '/creanciers' }, { label: 'Fiche créancier' }]],
  ['/creanciers', [{ label: 'Portefeuille' }, { label: 'Créanciers' }]],
  ['/debiteurs/nouveau', [{ label: 'Portefeuille' }, { label: 'Débiteurs', href: '/debiteurs' }, { label: 'Nouveau débiteur' }]],
  ['/debiteurs/import', [{ label: 'Portefeuille' }, { label: 'Débiteurs', href: '/debiteurs' }, { label: 'Importer des factures' }]],
  ['/debiteurs/', [{ label: 'Portefeuille' }, { label: 'Débiteurs', href: '/debiteurs' }, { label: 'Fiche débiteur' }]],
  ['/debiteurs', [{ label: 'Portefeuille' }, { label: 'Débiteurs' }]],
  ['/relances', [{ label: 'Recouvrement' }, { label: 'Relances' }]],
  ['/echeanciers', [{ label: 'Recouvrement' }, { label: 'Échéanciers' }]],
  ['/contentieux', [{ label: 'Recouvrement' }, { label: 'Contentieux' }]],
  ['/appels', [{ label: 'Recouvrement' }, { label: 'Appels' }]],
  ['/e-mails', [{ label: 'Communication' }, { label: 'E-mails' }]],
  ['/sms', [{ label: 'Communication' }, { label: 'SMS' }]],
  ['/documents/rediger', [{ label: 'Communication' }, { label: 'Tous les documents', href: '/documents' }, { label: 'Rédiger un courrier' }]],
  ['/documents/courriers', [{ label: 'Communication' }, { label: 'Suivi des courriers' }]],
  ['/documents', [{ label: 'Communication' }, { label: 'Tous les documents' }]],
  ['/parametres/techniques/', [{ label: 'Paramètres techniques', href: '/parametres/techniques' }, { label: 'Détail' }]],
  ['/parametres/techniques', [{ label: 'Paramètres techniques' }]],
  [
    '/parametres/modeles/e-mails/',
    [
      { label: 'Paramètres', href: '/parametres' },
      { label: 'Modèles de documents', href: '/parametres/modeles?onglet=e-mails-transactionnels' },
      { label: 'E-mail' },
    ],
  ],
  ['/parametres/modeles/', [{ label: 'Paramètres', href: '/parametres' }, { label: 'Modèles de documents', href: '/parametres/modeles' }, { label: 'Modèle' }]],
  ['/parametres/', [{ label: 'Paramètres', href: '/parametres' }, { label: 'Détail' }]],
  ['/parametres', [{ label: 'Paramètres' }]],
  ['/compte', [{ label: 'Compte' }, { label: 'Mon compte' }]],
  ['/aide/', [{ label: 'Aide', href: '/aide' }, { label: 'Article' }]],
  ['/aide', [{ label: 'Aide' }, { label: 'Centre d’aide' }]],
  ['/', [{ label: 'Tableau de bord' }]],
];

/** The title of the settings section an address opens: « /parametres/regles » → « Règles et validations ». */
/** Without accents nor capitals: « parametres » finds « Paramètres » (05/12/2026). */
const folded = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
/** Every word typed, anywhere in the text: « param tech » finds « Paramètres techniques ». */
const matchesAll = (typed: string, ...texts: string[]) => {
  const words = folded(typed).split(/\s+/u).filter(Boolean);
  const haystack = folded(texts.join(' '));
  return words.length > 0 && words.every((word) => haystack.includes(word));
};
/** The sections of Paramètres, by their title and what they hold. */
const SETTINGS_SECTIONS = [
  ...firmGroups().flatMap((group) => group.items.map((item) => ({ href: `/parametres/${item.id}`, title: item.title, sub: item.description }))),
  ...technicalGroups().flatMap((group) =>
    group.items.map((item) => ({ href: `/parametres/techniques/${item.id}`, title: item.title, sub: `Paramètres techniques · ${item.description}` })),
  ),
];

function sectionTitle(pathname: string) {
  const [, technical, id] = /^\/parametres\/(techniques\/)?([^/]+)$/u.exec(pathname) ?? [];
  if (!id) return undefined;
  return (technical ? technicalGroups() : firmGroups()).flatMap((group) => group.items).find((item) => item.id === id)?.title;
}

function useOnline() {
  return useSyncExternalStore(
    (notify) => {
      window.addEventListener('online', notify);
      window.addEventListener('offline', notify);
      return () => {
        window.removeEventListener('online', notify);
        window.removeEventListener('offline', notify);
      };
    },
    () => navigator.onLine,
  );
}

export function Shell() {
  const user = useCurrentUser();
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const scope = useCreditorScope();
  const updatePreferences = useUpdatePreferences();
  const online = useOnline();
  // The first page first (19/12/2026); the others are fetched two seconds later, in production only.
  useEffect(() => {
    if (!import.meta.env.PROD) return;
    const timer = setTimeout(() => void loadOtherPages(), 2_000);
    return () => clearTimeout(timer);
  }, []);
  const [presence, setPresence] = useState<'dispo' | 'pause' | 'absent'>('dispo');
  const [query, setQuery] = useState('');
  const [debounced] = useDebouncedValue(query.trim(), 200);
  // Read again every minute for what has just been received: not an action of the person, it keeps no session alive.
  const { data: shell } = useQuery({
    queryKey: ['shell'],
    queryFn: () => api(shellData, '/shell', { background: client.getQueryData(['shell']) !== undefined }),
    refetchInterval: SHELL_EVERY,
  });
  const {
    data: hits = [],
    isFetching: searchingApi,
    isError: searchFailed,
    refetch: searchAgain,
  } = useQuery({
    queryKey: ['search', debounced],
    queryFn: () => api(z.array(searchHit), '/search', { method: 'POST', body: { query: debounced } }),
    enabled: debounced.length > 0,
  });

  // The display of the profile, on every device; the one chosen on the sign-in page, while the profile has none yet.
  useAffichageProfil(user.preferences, ({ display }) => void updatePreferences({ display }));

  const confirm = useConfirm();
  const logout = useCallback(async () => {
    // Whatever the API answers, nothing must stay on screen nor in the cache.
    await signOut();
    client.clear();
    client.setQueryData(SESSION_KEY, null);
    await navigate('/connexion');
  }, [client, navigate]);
  // A click on « Se déconnecter » asks first (05/12/2026); the end of a session for inactivity does not.
  const askLogout = useCallback(
    () =>
      confirm({
        title: 'Se déconnecter ?',
        body: 'Vous quitterez votre session sur cet appareil. Ce qui n’est pas enregistré sera perdu.',
        confirmLabel: 'Se déconnecter',
        onConfirm: logout,
      }),
    [confirm, logout],
  );
  // With a code of the lock screen, the espace is locked instead of signed out (12/12/2026); refused without one.
  const lock = useCallback(async () => {
    const locked = await lockSession().catch(() => false);
    if (!locked) return logout();
    await client.invalidateQueries({ queryKey: SESSION_KEY });
  }, [client, logout]);
  const idle = useIdle(
    useCallback(() => void (user.unlockCode ? lock() : logout()), [user.unlockCode, lock, logout]),
    // A closed session comes back as nobody: the sign-in page opens.
    useCallback(() => void client.refetchQueries({ queryKey: SESSION_KEY }), [client]),
  );
  const goTo = useCallback(
    (letter: string) => {
      const target = GO_TO[letter];
      // A part not ready opens its « Bientôt disponible » page.
      if (!target) return false;
      void navigate(target);
      return true;
    },
    [navigate],
  );
  const read = async (ids: string[]) => {
    await api(z.undefined(), '/notifications/read', { method: 'POST', body: { ids } });
    await client.invalidateQueries({ queryKey: ['shell'] });
  };

  useNewNotifications(shell?.notifications, (item) => {
    if (item) void read([item.id]);
    void navigate(item?.href ?? '/notifications');
  });

  const counts = shell?.counts;
  // Ordered by the work of the day (request of the user, 19/12/2026): the overview, whom it is about, what is done for them,
  // what is written, then the money. « Rédiger un courrier » is an action: « Créer › Courrier ».
  const menu: SidebarGroup[] = [
    {
      id: 'top',
      items: [
        { href: '/', label: 'Tableau de bord', icon: 'dashboard' },
        // « Performance » is a section of « Rapports » (« Statistiques » from 14 to 17/12/2026), the Developer's too (19/12/2026).
        {
          href: '/rapports',
          label: 'Rapports',
          icon: 'chart',
          ...(user.role === 'CLAIMS_OFFICER' ? {} : { count: counts?.teamOnline, countTone: 'muted' as const, countLabel: 'gestionnaires en ligne' }),
        },
      ],
    },
    {
      id: 'por',
      label: 'Portefeuille',
      items: [
        { href: '/debiteurs', label: 'Débiteurs', icon: 'users' },
        { href: '/creanciers', label: 'Créanciers', icon: 'building' },
        // Enrichissement (19/12/2026): files of companies and contacts completed from public sources.
        { href: '/enrichissement', label: 'Enrichissement', icon: 'upload' },
      ],
    },
    {
      id: 'rec',
      label: 'Recouvrement',
      items: [
        { href: '/relances', label: 'Relances', icon: 'agenda', count: counts?.remindersToday, countTone: 'navy', countLabel: 'relances aujourd’hui' },
        { href: '/appels', label: 'Appels', icon: 'phone', count: counts?.callQueue, countTone: 'muted', countLabel: 'appels en file' },
        { href: '/echeanciers', label: 'Échéanciers', icon: 'plan' },
        {
          href: '/contentieux',
          label: 'Contentieux',
          icon: 'gavel',
          count: counts?.litigationUrgent,
          countTone: 'rose',
          countLabel: 'accords de créancier attendus',
        },
      ],
    },
    {
      id: 'com',
      label: 'Communication',
      items: [
        { href: '/e-mails', label: 'E-mails', icon: 'mail', count: counts?.unreadEmails, countTone: 'yellow', countLabel: 'e-mails non lus' },
        { href: '/sms', label: 'SMS', icon: 'sms', count: counts?.unreadSms, countTone: 'yellow', countLabel: 'SMS non lus' },
        { href: '/documents/courriers', label: 'Suivi des courriers', icon: 'lrar' },
        { href: '/documents', label: 'Tous les documents', icon: 'file' },
      ],
    },
    {
      id: 'fin',
      label: 'Finances',
      items: [
        { href: '/facturation', label: 'Facturation', icon: 'invoice' },
        { href: '/facturation/reversements', label: 'Reversements', icon: 'euro' },
        // Comptabilité (17/12/2026): the commission invoiced each month, and the dedicated account; the rights of Facturation.
        { href: '/comptabilite', label: 'Comptabilité', icon: 'bank' },
      ],
    },
  ];
  // The entries of the parts not ready stay, greyed with « Bientôt », without a counter (DECISIONS.md, 28/11/2026).
  // A page the role cannot open is not offered (19/12/2026): its address still says why.
  const groups = menu.flatMap((group) => {
    const open = group.items.filter((item) => canOpen(item.href, user));
    return open.length ? [{ ...group, items: open.map((item) => (pending(item.href) ? { ...item, count: undefined, soon: true } : item)) }] : [];
  });
  const items = groups.flatMap((group) => group.items.map((item) => item.href));
  const active =
    [...items, '/parametres'].filter((href) => href === pathname || (href !== '/' && pathname.startsWith(`${href}/`))).sort((a, b) => b.length - a.length)[0] ??
    '';
  const found = TRAILS.find(([prefix]) => pathname === prefix || pathname.startsWith(prefix.endsWith('/') ? prefix : `${prefix}/`))?.[1] ?? [
    { label: 'Legarec' },
  ];
  // A settings section names itself (« Règles et validations ») instead of « Détail ».
  const trail = found.at(-1)?.label === 'Détail' ? [...found.slice(0, -1), { label: sectionTitle(pathname) ?? 'Détail' }] : found;
  // Breadcrumb of a file, read from the same answer as the page.
  const caseId = /^\/debiteurs\/(?!nouveau$)([^/]+)$/.exec(pathname)?.[1];
  const { data: openCase } = useApi(caseDetail, `/cases/${caseId}`, { enabled: !!caseId && canOpen('/debiteurs', user) });
  // The API noted the case as it read it: the frame is read again once, so that the case comes first among the recent
  // ones under the search box (DECISIONS.md, 28/11/2026).
  const opened = openCase ? `d:${openCase.id}` : undefined;
  const firstRecent = shell ? (shell.recentCases[0]?.id ?? '') : undefined;
  useEffect(() => {
    if (opened && firstRecent !== undefined && opened !== firstRecent) void client.invalidateQueries({ queryKey: ['shell'] });
  }, [client, opened, firstRecent]);
  const creditorId = /^\/creanciers\/(?!nouveau$)([^/]+)(?:\/modifier)?$/.exec(pathname)?.[1];
  const { data: openCreditor } = useApi(creditorDetail, `/creditors/${creditorId}`, { enabled: !!creditorId && canOpen('/creanciers', user) });
  const steps =
    creditorId && openCreditor
      ? [{ label: 'Portefeuille' }, { label: 'Créanciers', href: '/creanciers' }, { label: companyName(openCreditor.name) }]
      : caseId && openCase
        ? [
            { label: 'Créanciers', href: '/creanciers' },
            { label: companyName(openCase.creditor), href: `/creanciers/${openCase.creditorId}` },
            { label: openCase.isIndividual ? fullName(openCase.name) : companyName(openCase.name) },
          ]
        : trail;
  const acting = delegationFor(pathname, user, search);
  const typed = query.trim();
  // The moves of the search, for the role alone: what can be created, then the screens; all of them before anything is typed.
  const creations = CREATE.filter(({ href }) => canOpen(href, user) && (href !== '/debiteurs/import' || directs(user.role)));
  const actionHits = creations.flatMap(({ action, href }) => (action && (!typed || matchesAll(typed, action)) ? [{ action, href }] : []));
  const pageHits = PAGES.filter(([href, label]) => canOpen(href, user) && (!typed || matchesAll(typed, label)));
  const sectionHits = typed ? SETTINGS_SECTIONS.filter((item) => canOpen(item.href, user) && matchesAll(typed, item.title, item.sub)).slice(0, 4) : [];
  // The articles of the help are only loaded once something is typed.
  const { data: articles = [] } = useQuery({
    queryKey: ['help-titles'],
    queryFn: async () => (await import('../features/help/articles')).ARTICLES.map(({ slug, title, summary }) => ({ slug, title, summary })),
    enabled: typed.length > 1,
    staleTime: Infinity,
  });
  const helpHits = typed.length > 1 ? articles.filter((item) => matchesAll(typed, item.title, item.summary)).slice(0, 3) : [];
  // Before anything is typed, the last cases opened; then what the API finds.
  const caseHits = typed
    ? debounced
      ? hits.map((hit) => ({ ...hit, group: GROUP_LABEL[hit.kind], kind: HIT_KIND[hit.kind] }))
      : []
    : (shell?.recentCases ?? []).map((hit) => ({ ...hit, id: `recent:${hit.id}`, group: 'Dossiers récents', kind: HIT_KIND[hit.kind] }));

  return (
    <div className={css.root} data-density={user.preferences.density}>
      <a href="#contenu" className={css.skip}>
        Aller au contenu
      </a>
      <Sidebar
        active={active}
        groups={groups}
        footer={[{ href: '/parametres', label: 'Paramètres', icon: 'sliders' }]}
        creditors={shell?.creditors ?? []}
        creditorId={scope.id}
        creditorsHref="/creanciers"
        onCreditor={scope.setId}
        // Remembered in the profile, as the theme (DECISIONS.md, 28/11/2026).
        collapsed={user.preferences.menuCollapsed}
        onCollapsed={(menuCollapsed) => void updatePreferences({ menuCollapsed })}
        closedGroups={user.preferences.menuClosedGroups}
        onClosedGroups={(menuClosedGroups) => void updatePreferences({ menuClosedGroups })}
      />
      <div className={css.main}>
        <Topbar
          trail={steps}
          account={{ name: personName(user.firstName, user.lastName), email: user.email, roleLabel: ROLE_LABELS[user.role], extension: user.extension }}
          presence={{ value: presence, onChange: setPresence }}
          search={{
            query,
            onQuery: setQuery,
            onOpen: (hit) => void navigate(hit.href),
            // While the API is asked, « Recherche… » rather than « Aucun résultat ».
            loading: typed.length > 0 && (debounced !== typed || searchingApi),
            // It did not answer: said, with « Réessayer », rather than « Aucun résultat » (13/12/2026).
            error: typed.length > 0 && debounced === typed && searchFailed,
            onRetry: () => void searchAgain(),
            hits: [
              ...caseHits,
              ...actionHits.map((item) => ({
                id: `action:${item.action}`,
                group: 'Actions',
                title: item.action,
                sub: pending(item.href) ? 'Action · bientôt disponible' : 'Action',
                href: item.href,
                initials: '+',
                kind: 'action' as const,
              })),
              ...pageHits.map(([href, label]) => ({
                id: `page:${href}`,
                group: typed ? 'Pages' : 'Accès rapide',
                title: label,
                sub: pending(href) ? 'Page · bientôt disponible' : 'Page',
                href,
                initials: '→',
                kind: 'page' as const,
              })),
              ...sectionHits.map((item) => ({
                id: `section:${item.href}`,
                group: 'Paramètres',
                title: item.title,
                sub: item.sub,
                href: item.href,
                initials: '⚙',
                kind: 'setting' as const,
              })),
              ...helpHits.map((item) => ({
                id: `help:${item.slug}`,
                group: 'Aide',
                title: item.title,
                sub: item.summary,
                href: `/aide/${item.slug}`,
                initials: '?',
                kind: 'help' as const,
              })),
            ],
          }}
          createItems={creations.map(({ group, label, href, icon, key }) => ({ group, label, href, icon, key, soon: !!pending(href) }))}
          notifications={{
            href: '/notifications',
            preferencesHref: '/compte?onglet=notifications',
            items: (shell?.notifications ?? []).map((item) => ({ ...item, ...NOTIFICATION[item.kind] })),
            onRead: (id) => void read([id]),
            onReadAll: () => void read((shell?.notifications ?? []).map((item) => item.id)),
          }}
          accountLinks={[{ label: 'Mon profil', href: '/compte?onglet=profil', icon: 'user' }]}
          display={{
            value: { theme: user.preferences.theme, display: user.preferences.display },
            onChange: ({ theme, display }) => void updatePreferences({ theme, display }),
          }}
          delegation={
            acting && (holdsDelegation(user, 'TECHNICAL') || holdsDelegation(user, 'ADMINISTRATIVE'))
              ? { directorName: user.directorName, kinds: acting }
              : undefined
          }
          offline={!online}
          onRetry={() => void client.refetchQueries()}
          helpHref="/aide"
          keyGroups={keyGroups()}
          onGoTo={goTo}
          onLogout={askLogout}
          onLock={user.unlockCode ? () => void lock() : undefined}
          lockHref="/compte?onglet=securite"
        />
        <AnnonceDePage section={[...trail].reverse().find((step) => step.href)?.label ?? trail.at(-1)?.label} />
        <main id="contenu" className={css.page} tabIndex={-1}>
          {/* « Prévenir les utilisateurs » (17/12/2026): a scheduled maintenance, announced by the API. */}
          <BandeauMaintenance />
          {/* The technical settings show their own refusal, with the wording of the mockup. */}
          {canOpen(pathname, user) || pathname.startsWith('/parametres/techniques') ? (
            <Suspense fallback={<ChargementDePage />}>
              <Outlet />
            </Suspense>
          ) : (
            <AccessDenied />
          )}
        </main>
      </div>
      {/* Without the calls, no page asks for an incoming call; nor does whoever handles no case (the API refuses them). */}
      {ready('calls') && canOpen('/appels', user) && <IncomingCall />}
      {idle.warning && <SessionExpiry secondsLeft={idle.secondsLeft} onStay={idle.stay} onLogout={() => void logout()} locks={user.unlockCode === true} />}
    </div>
  );
}
