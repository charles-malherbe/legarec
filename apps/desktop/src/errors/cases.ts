import type { ErrorKind, IconName } from '@legarec/ui';
import { ApiError } from '@legarec/platform';

/**
 * What can go wrong in the desktop application (28/12/2026, « Récrire en partant de zéro pour Tauri V2 »), said by what
 * happened and not by the page of a site: a screen that does not exist, a role refused, a screen that broke, the computer
 * without a network, and each answer by which the service says that it cannot serve.
 */
export type Case = 'not-found' | 'forbidden' | 'screen' | 'network' | 'server' | 'not-ready' | 'unavailable' | 'busy' | 'session';

export interface Failed {
  name: Case;
  /** The answer of the service, when there was one: shown as « Erreur 503 », and copied with the details. */
  status: number | null;
}

/**
 * What happened, from what the portal knows (`kind`) and from what failed (`error`): the answer of the API tells more than
 * the kind, and a request that never left the computer is a network that is missing.
 */
export function failed(kind: ErrorKind, error?: unknown): Failed {
  if (kind === 'forbidden') return { name: 'forbidden', status: 403 };
  if (kind === 'not-found') return { name: 'not-found', status: 404 };
  if (error instanceof ApiError) {
    const { status } = error;
    if (status === 403) return { name: 'forbidden', status };
    if (status === 404) return { name: 'not-found', status };
    if (status === 429) return { name: 'busy', status };
    if (status === 501) return { name: 'not-ready', status };
    if (status === 502 || status === 503 || status === 504) return { name: 'unavailable', status };
    if (status >= 500) return { name: 'server', status };
  }
  // What the native side throws when the request could not leave, as `fetch` does (transport.ts).
  if (error instanceof TypeError && kind === 'session') return { name: 'network', status: null };
  return { name: kind === 'session' ? 'session' : 'screen', status: null };
}

export type Run = 'retry' | 'reload' | 'search' | 'close';
export interface Action {
  label: string;
  icon?: IconName;
  /** A page of the portal: only where somebody is signed in, in the main window. */
  href?: string;
  run?: Run;
}

export interface Content {
  icon: IconName;
  tone: 'info' | 'warning' | 'danger' | 'neutral';
  title: string;
  text: string;
  /** The first one is the one to press. */
  actions: Action[];
  links: Action[];
  /** Whether the support can help: a role refused is told whom to ask instead. */
  support: boolean;
}

const RETRY: Action = { label: 'Réessayer', icon: 'refresh', run: 'retry' };
const RELOAD: Action = { label: 'Recharger la fenêtre', run: 'reload' };
const HOME: Action = { label: 'Retour au tableau de bord', icon: 'arrow-left', href: '/' };
const BY_ITSELF = 'Rien n’est perdu : l’application reprend d’elle-même dès qu’il répond.';

export const CONTENTS: Record<Case, Content> = {
  'not-found': {
    icon: 'search-minus',
    tone: 'info',
    title: 'Page introuvable',
    text: 'Cette adresse ne mène à aucun écran de Legarec. Le lien est peut-être ancien, ou le dossier a été archivé : la recherche le retrouve par nom, SIRET ou numéro de facture.',
    actions: [HOME, { label: 'Rechercher un dossier', icon: 'search', run: 'search' }],
    links: [{ label: 'Centre d’aide', href: '/aide' }],
    support: true,
  },
  forbidden: {
    icon: 'lock',
    tone: 'warning',
    title: 'Accès réservé',
    text: 'Cet écran est réservé à d’autres rôles. Si vous pensez en avoir besoin, demandez l’accès à un responsable du recouvrement.',
    actions: [HOME, { label: 'Voir mes droits', href: '/compte?onglet=profil' }],
    links: [{ label: 'Rôles et permissions', href: '/aide/roles-et-permissions' }],
    support: false,
  },
  screen: {
    icon: 'alert',
    tone: 'danger',
    title: 'Cet écran n’a pas pu s’afficher',
    text: 'Une erreur l’a interrompu. Ce qui était enregistré est conservé : réessayez, puis vérifiez votre dernière action.',
    actions: [RETRY, RELOAD],
    links: [{ label: 'Retour au tableau de bord', href: '/' }],
    support: true,
  },
  network: {
    icon: 'cloud-off',
    tone: 'neutral',
    title: 'Connexion impossible',
    text: `Legarec ne joint pas son service. Vérifiez la connexion à Internet de cet ordinateur. ${BY_ITSELF}`,
    actions: [RETRY],
    links: [],
    support: false,
  },
  server: {
    icon: 'alert',
    tone: 'danger',
    title: 'Un incident technique est en cours',
    text: 'Le service a rencontré une erreur. Ce qui était enregistré est conservé : réessayez, puis vérifiez votre dernière action.',
    actions: [RETRY, RELOAD],
    links: [
      { label: 'Retour au tableau de bord', href: '/' },
      { label: 'État des services', href: '/aide#etat-des-services' },
    ],
    support: true,
  },
  'not-ready': {
    icon: 'tool',
    tone: 'info',
    title: 'Fonction pas encore disponible',
    text: 'Le service ne propose pas encore ce qui vient d’être demandé. Rien n’a été modifié.',
    actions: [HOME, RETRY],
    links: [{ label: 'État des services', href: '/aide#etat-des-services' }],
    support: true,
  },
  unavailable: {
    icon: 'cloud-off',
    tone: 'warning',
    title: 'Le service est momentanément indisponible',
    text: `Le serveur de Legarec ne répond pas pour l’instant. ${BY_ITSELF}`,
    actions: [RETRY],
    links: [{ label: 'État des services', href: '/aide#etat-des-services' }],
    support: true,
  },
  busy: {
    icon: 'clock',
    tone: 'warning',
    title: 'Trop de demandes à la fois',
    text: 'Le service en a reçu trop en peu de temps. Patientez une minute, puis réessayez : rien n’est perdu.',
    actions: [RETRY],
    links: [],
    support: true,
  },
  session: {
    icon: 'cloud-off',
    tone: 'neutral',
    title: 'Le service ne répond pas',
    text: `Votre session n’a pas pu être vérifiée. ${BY_ITSELF}`,
    actions: [RETRY],
    links: [],
    support: true,
  },
};

/**
 * What can be pressed where the screen is shown. Without the frame, nobody is known to be signed in: a page of the portal
 * would only lead to the sign-in. A case in its own window keeps to its case: its window closes, the main one has the rest.
 */
export function actionsFor(content: Content, place: { framed: boolean; detached: boolean }): Pick<Content, 'actions' | 'links'> {
  if (place.detached) {
    const own = content.actions.filter((action) => action.run === 'retry' || action.run === 'reload');
    return { actions: [...own, { label: 'Fermer la fenêtre', icon: own.length ? undefined : 'x', run: 'close' }], links: [] };
  }
  if (place.framed) return { actions: content.actions, links: content.links };
  const own = content.actions.filter((action) => !action.href && action.run !== 'search');
  return { actions: own.length ? own : [RETRY], links: [] };
}

/**
 * What the support is given, in one line to paste: the version, what happened, the answer and the number of the request
 * when the service gave them, the time. Neither an address nor a name: nothing of a debtor leaves the screen with it.
 */
export function detailsOf(given: { version: string; title: string; status: number | null; reference: string | null; at: Date }): string {
  const when = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' }).format(given.at);
  return [
    `Legarec ${given.version}`.trim(),
    given.title,
    given.status ? `erreur ${given.status}` : null,
    given.reference ? `référence ${given.reference}` : null,
    when,
  ]
    .filter(Boolean)
    .join(' · ');
}
