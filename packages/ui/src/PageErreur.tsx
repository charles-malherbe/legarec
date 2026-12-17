import { ApiError } from '@legarec/platform';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useAffichageAppareil } from './affichage';
import { titreDePage } from './AnnonceDePage';
import { Bouton } from './Bouton';
import { BoutonsAffichage } from './BoutonsAffichage';
import { LienEmail, LienTelephone } from './Contact';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { Marque } from './Marque';
import css from './PageErreur.module.css';
import { PiedDePage } from './PiedDePage';

const PHONE = '01 87 88 02 98';
/** The support of the team (DECISIONS.md, 13/12/2026), and the address the creditors write to. */
const SUPPORT = 'support@legarec.fr';
const FIRM = 'recouvrement@legarec.fr';

export interface EcranDeMarqueProps {
  /** The situation, drawn above the title; decorative. */
  icon: IconName;
  tone?: 'info' | 'warning' | 'danger' | 'neutral';
  /** Above the title: « Erreur 404 ». Never for the debtors, who are not told a technical code. */
  kicker?: string;
  title: string;
  text: ReactNode;
  /** Between the text and the actions (the countdown of the maintenance page). */
  children?: ReactNode;
  /** The buttons, the first one filled. */
  actions?: ReactNode;
  /** Other ways out, as links under the buttons. */
  links?: ReactNode;
  /** Who to reach, and how. */
  contact?: ReactNode;
  /** The number the API gave to the request that failed, to quote: never made up in the browser. */
  reference?: { label: string; value: string } | null;
  /** The line under the name of the firm, as the portal writes it. */
  subtitle?: string;
  /** Where the brand leads; none while nothing can be opened (maintenance). */
  homeHref?: string;
  /** « Aide » in the footer. */
  helpHref?: string;
  /** Inside the frame of its portal (the shell of the espace): neither header nor footer of its own. */
  embedded?: boolean;
}

/**
 * The frame of the error pages and of the maintenance page of the three portals (14/12/2026): the firm and the display
 * buttons, one card (icon, title, plain text, actions, contact, the reference given by the API), the footer. The title
 * takes the focus as soon as the screen shows, so that a screen reader says at once where the person is.
 */
export function EcranDeMarque(props: EcranDeMarqueProps) {
  const { icon, tone = 'info', kicker, title, text, children, actions, links, contact, reference, embedded = false } = props;
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  useEffect(() => {
    const active = document.activeElement;
    // Inside a portal, the focus is never taken from what the person has opened meanwhile (the search, a window).
    if (embedded && active && active !== document.body && !heading.current?.closest('main')?.contains(active)) return;
    heading.current?.focus({ preventScroll: true });
  }, [embedded]);
  // The title of the tab (WCAG 2.4.2); inside a portal, the portal writes it from this title.
  useEffect(() => {
    if (!embedded) document.title = titreDePage(title);
  }, [embedded, title]);
  const card = (
    <section className={css.card} aria-labelledby={id} data-embedded={embedded || undefined}>
      <span aria-hidden className={css.icon} data-tone={tone}>
        <Icone icon={icon} size={24} stroke={1.8} />
      </span>
      {kicker && <p className={css.kicker}>{kicker}</p>}
      <h1 ref={heading} id={id} tabIndex={-1} className={css.title}>
        {title}
      </h1>
      <span aria-hidden className={css.rule} />
      <p className={css.text}>{text}</p>
      {children}
      {actions && <div className={css.actions}>{actions}</div>}
      {links && <div className={css.links}>{links}</div>}
      {(contact || reference) && (
        <div className={css.contact}>
          {contact}
          {reference && (
            <p className={css.reference}>
              {reference.label} : <code>{reference.value}</code>
            </p>
          )}
        </div>
      )}
    </section>
  );
  return embedded ? card : <Cadre {...props}>{card}</Cadre>;
}

function Cadre({ subtitle, homeHref, helpHref, children }: Pick<EcranDeMarqueProps, 'subtitle' | 'homeHref' | 'helpHref'> & { children: ReactNode }) {
  // No session to read it from: the display stays on the device, as on the sign-in pages.
  const [shown, show] = useAffichageAppareil();
  const brand = <Marque subtitle={subtitle} />;
  return (
    <div data-brand className={css.root}>
      <header className={css.top}>
        <div className={css.topInner}>
          {homeHref ? (
            <Link to={homeHref} className={css.brand}>
              {brand}
            </Link>
          ) : (
            brand
          )}
          <BoutonsAffichage value={shown} onChange={show} />
        </div>
      </header>
      <main className={css.main}>{children}</main>
      <PiedDePage helpHref={helpHref} />
    </div>
  );
}

export type ErrorPortal = 'espace' | 'partenaires' | 'paiement';
/** Page not found (404), reserved to other roles (403), a screen that failed (500), a session that cannot be read. */
export type ErrorKind = 'not-found' | 'forbidden' | 'error' | 'session';

/**
 * The number the API gives to a request it could not answer (`requestId` of a 500, logged with it), to quote to whoever
 * helps; null for anything else. Never made up in the browser.
 */
export function referenceErreur(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  const sent = (error.body as { requestId?: unknown } | undefined)?.requestId;
  return typeof sent === 'string' && /^[\w-]{6,64}$/u.test(sent) ? sent : null;
}

type Action = { label: string; icon?: IconName; href?: string; run?: 'retry' | 'reload' | 'search' };
interface Content {
  icon: IconName;
  tone: EcranDeMarqueProps['tone'];
  kicker?: string;
  title: string;
  text: string;
  actions: Action[];
  links?: Action[];
  contact?: ReactNode;
}

const RETRY: Action = { label: 'Réessayer', icon: 'refresh', run: 'retry' };
const RELOAD: Action = { label: 'Recharger la page', run: 'reload' };
const SESSION_LOST = 'Rien n’est perdu : la page revient d’elle-même dès que le service répond.';
/** The portal beside the logo; the logo already says « Cabinet de recouvrement » (17/12/2026). */
const SUBTITLES: Record<ErrorPortal, string | undefined> = {
  espace: undefined,
  partenaires: 'Espace créancier',
  paiement: undefined,
};
const REFERENCES: Record<ErrorPortal, string> = {
  espace: 'Référence à communiquer au support',
  partenaires: 'Référence à communiquer au cabinet',
  paiement: 'Référence à donner si vous nous appelez',
};

function espaceContent(kind: ErrorKind): Content {
  switch (kind) {
    case 'forbidden':
      return {
        icon: 'lock',
        tone: 'warning',
        kicker: 'Erreur 403',
        title: 'Accès réservé',
        text: 'Cette page est réservée à d’autres rôles. Si vous pensez en avoir besoin, demandez l’accès à un responsable du recouvrement.',
        actions: [
          { label: 'Retour au tableau de bord', icon: 'arrow-left', href: '/' },
          { label: 'Voir mes droits', href: '/compte?onglet=profil' },
        ],
        links: [{ label: 'Rôles et permissions', href: '/aide/roles-et-permissions' }],
      };
    case 'error':
      return {
        icon: 'alert',
        tone: 'danger',
        kicker: 'Erreur 500',
        title: 'Un incident technique est en cours',
        text: 'La page n’a pas pu s’afficher. Ce qui était enregistré est conservé : réessayez, puis vérifiez votre dernière action.',
        actions: [RETRY, RELOAD],
        links: [
          { label: 'Retour au tableau de bord', href: '/' },
          // The card of the help page itself (13/12/2026).
          { label: 'État des services', href: '/aide#etat-des-services' },
        ],
      };
    case 'session':
      return {
        icon: 'cloud-off',
        tone: 'neutral',
        title: 'Le service ne répond pas',
        text: `Votre session n’a pas pu être vérifiée. ${SESSION_LOST}`,
        actions: [RETRY],
      };
    default:
      return {
        icon: 'search-minus',
        tone: 'info',
        kicker: 'Erreur 404',
        title: 'Page introuvable',
        text: 'Le lien est peut-être ancien, ou le dossier a été archivé. Utilisez la recherche pour le retrouver par nom, SIRET ou numéro de facture.',
        actions: [
          { label: 'Retour au tableau de bord', icon: 'arrow-left', href: '/' },
          { label: 'Rechercher un dossier', icon: 'search', run: 'search' },
        ],
        links: [{ label: 'Centre d’aide', href: '/aide' }],
      };
  }
}

/**
 * The team: back to the dashboard, the search, the help, « État des services »; the support by e-mail, the subject of the
 * message carrying the title and the reference. A role refused is told whom to ask instead.
 */
function espace(kind: ErrorKind, reference: string | null): Content {
  const content = espaceContent(kind);
  if (kind === 'forbidden') return content;
  const subject = reference ? `${content.title} · référence ${reference}` : content.title;
  return {
    ...content,
    contact: (
      <p>
        {kind === 'not-found' ? 'Besoin d’aide ?' : 'Le problème continue ?'} Écrivez au support : <LienEmail address={SUPPORT} subject={subject} />
      </p>
    ),
  };
}

/** The creditors: back to their dashboard, the firm by e-mail and by phone. They are never refused a page: the API answers 404. */
function partenaires(kind: ErrorKind, signedIn: boolean): Content {
  const firm = (
    <p>
      Le problème continue ? Appelez le cabinet au <LienTelephone number={PHONE} />, ou écrivez à <LienEmail address={FIRM} />.
    </p>
  );
  switch (kind) {
    case 'error':
      return {
        icon: 'alert',
        tone: 'danger',
        kicker: 'Erreur 500',
        title: 'Un incident technique est en cours',
        text: 'La page n’a pas pu s’afficher. Vos dossiers ne sont pas touchés : réessayez, ou rechargez la page.',
        actions: [RETRY, RELOAD],
        links: [{ label: 'Retour au tableau de bord', href: '/' }],
        contact: firm,
      };
    case 'session':
      return {
        icon: 'cloud-off',
        tone: 'neutral',
        title: 'Le service ne répond pas',
        text: `Votre session n’a pas pu être vérifiée. ${SESSION_LOST}`,
        actions: [RETRY],
        contact: firm,
      };
    default:
      return {
        icon: 'search-minus',
        tone: 'info',
        kicker: 'Erreur 404',
        title: 'Page introuvable',
        text: 'Le lien est peut-être ancien, ou la page a été déplacée. Vos dossiers restent accessibles depuis votre tableau de bord.',
        actions: [
          // Signed out, the dashboard would only lead to the sign-in: it is offered as such.
          signedIn ? { label: 'Retour au tableau de bord', icon: 'arrow-left', href: '/' } : { label: 'Se connecter', href: '/connexion' },
          { label: 'Écrire au cabinet', icon: 'mail', href: `mailto:${FIRM}` },
        ],
        contact: (
          <p>
            Vous pouvez aussi appeler le cabinet au <LienTelephone number={PHONE} />.
          </p>
        ),
      };
  }
}

/**
 * The debtors, in plain words and without any code: back to their space or to the access page, the firm by phone, or
 * by writing from the space (or from the limited access, without the code).
 */
function paiement(kind: ErrorKind, signedIn: boolean): Content {
  const call = (
    <p>
      Une question ? Appelez-nous au <LienTelephone number={PHONE} />.
    </p>
  );
  switch (kind) {
    case 'error':
      return {
        icon: 'alert',
        tone: 'danger',
        title: 'Un problème est survenu',
        text: 'La page n’a pas pu s’afficher. Votre dossier n’est pas touché : réessayez, ou rechargez la page.',
        actions: [RETRY, RELOAD],
        contact: call,
      };
    case 'session':
      return {
        icon: 'cloud-off',
        tone: 'neutral',
        title: 'Le service ne répond pas',
        text: `Votre espace ne peut pas s’ouvrir pour le moment. ${SESSION_LOST}`,
        actions: [RETRY],
        contact: call,
      };
    default:
      return {
        icon: 'search-minus',
        tone: 'info',
        title: 'Page introuvable',
        text: signedIn
          ? 'Cette adresse ne mène à aucune page de votre espace. Votre dossier reste accessible depuis l’accueil.'
          : 'Cette adresse ne mène à aucune page. Vérifiez le lien reçu, ou ouvrez votre dossier avec votre identifiant et votre code d’accès.',
        actions: [
          signedIn ? { label: 'Retour à mon espace', icon: 'arrow-left', href: '/espace' } : { label: 'Accéder à mon dossier', href: '/' },
          { label: 'Écrire au cabinet', icon: 'mail', href: signedIn ? '/espace/messages' : '/acces-limite' },
        ],
        contact: call,
      };
  }
}

export interface PageErreurProps {
  portal: ErrorPortal;
  kind: ErrorKind;
  /** `requestId` of the API, read by `referenceErreur`: shown only when the API gave one. */
  reference?: string | null;
  /** « Réessayer »: the session asked again, or the screen drawn again after a failure; the page is loaded again otherwise. */
  onRetry?: () => void;
  /** Partenaires and paiement: whoever has signed in goes back to their space; the others, to the sign-in or access page. */
  signedIn?: boolean;
  /** What the screen knows better (« Ce dossier est suivi par un autre collaborateur… »). */
  text?: string;
  /** Inside the shell of the espace (`AccessDenied`). */
  embedded?: boolean;
}

/**
 * Every error screen of the three portals (14/12/2026, « Améliorer écran verrouillage, maintenance et toutes les erreurs
 * (404...) »), each portal with the actions that fit whoever uses it. Nothing personal, no stack trace: what failed is
 * only said in plain words.
 */
export function PageErreur({ portal, kind, reference = null, onRetry, signedIn = false, text, embedded = false }: PageErreurProps) {
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const content = portal === 'paiement' ? paiement(kind, signedIn) : portal === 'partenaires' ? partenaires(kind, signedIn) : espace(kind, reference);
  const reload = () => window.location.reload();
  const runs = {
    retry: onRetry ?? reload,
    reload,
    // The search of the espace opens over the dashboard, or over the page itself inside the shell (Topbar).
    search: () => void navigate(embedded ? `${pathname}${search}` : '/', { replace: embedded, state: { search: true } }),
  };
  const [first, ...others] = content.actions;
  const button = (action: Action, variant: 'primary' | 'secondary') => (
    <Bouton
      key={action.label}
      variant={variant}
      size="lg"
      label={action.label}
      icon={action.icon}
      href={action.href}
      onPress={action.run ? runs[action.run] : undefined}
    />
  );
  return (
    <EcranDeMarque
      icon={content.icon}
      tone={content.tone}
      kicker={content.kicker}
      title={content.title}
      text={text ?? content.text}
      actions={
        first && (
          <>
            {button(first, 'primary')}
            {others.map((action) => button(action, 'secondary'))}
          </>
        )
      }
      links={content.links?.map((action) => (
        <Bouton key={action.label} variant="link" label={action.label} href={action.href} />
      ))}
      contact={content.contact}
      reference={reference ? { label: REFERENCES[portal], value: reference } : null}
      subtitle={SUBTITLES[portal]}
      homeHref={portal === 'paiement' && signedIn ? '/espace' : '/'}
      helpHref={portal === 'paiement' ? undefined : '/aide'}
      embedded={embedded}
    />
  );
}
