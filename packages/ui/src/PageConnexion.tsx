import { nativeHost } from '@legarec/platform';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAffichageAppareil } from './affichage';
import { AnnonceDePage } from './AnnonceDePage';
import { BoutonsAffichage } from './BoutonsAffichage';
import { CadreMarine } from './CadreMarine';
import cadre from './CadreMarine.module.css';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { Marque } from './Marque';
import css from './PageConnexion.module.css';
import { PiedDePage } from './PiedDePage';

export type Portail = 'espace' | 'partenaires';
/** Portal shown by the login screens; set once at the root of each app. */
export const PortailContext = createContext<Portail>('espace');
type Feature = { icon: IconName; title: string; text: string };
/** Help reachable without an account: the help of the creditors' portal, the sign-in help of the staff's portal. */
type Help = { href: string; label: string };
export const PORTAILS: Record<Portail, { domain: string; kicker: string; headline: string; title: string; text: string; help: Help; features: Feature[] }> = {
  espace: {
    domain: 'espace.legarec.fr',
    kicker: 'Portail interne Legarec',
    headline: 'Appels, relances et dossiers, au même endroit.',
    title: 'Connexion à l’espace Legarec',
    text: 'Réservé aux collaborateurs du cabinet.',
    help: { href: '/aide-connexion', label: 'Aide à la connexion' },
    features: [
      { icon: 'phone', title: 'Appels, SMS et e-mails', text: 'Tout l’historique au même endroit, par dossier' },
      { icon: 'calendar', title: 'Agenda et suivi des relances', text: 'Relances automatiques et actions du jour' },
      { icon: 'file', title: 'Historique des fichiers', text: 'Courriers, pièces et actes de chaque dossier' },
    ],
  },
  partenaires: {
    domain: 'partenaires.legarec.fr',
    kicker: 'Portail créanciers',
    headline: 'Suivez vos créances confiées à Legarec.',
    title: 'Connexion à votre espace créancier',
    text: 'Suivez vos dossiers et transmettez vos pièces.',
    help: { href: '/aide', label: 'Aide à la connexion' },
    features: [
      { icon: 'chart', title: 'Avancement de vos dossiers', text: 'Relances, promesses, échéanciers et contentieux' },
      { icon: 'upload', title: 'Transmission des pièces', text: 'Factures, contrats et justificatifs, en toute sécurité' },
      { icon: 'euro', title: 'Reversements et relevés', text: 'Sommes recouvrées et relevés mensuels' },
    ],
  },
};
const PILLS = ['Données hébergées en France', 'Conforme RGPD'];
export interface PagePresentationProps {
  children: ReactNode;
  kicker: string;
  headline: ReactNode;
  features: Feature[];
  /** The first one has the padlock. */
  pills?: string[];
  /** A picture beside the features, on a wide screen only. */
  visual?: ReactNode;
  /** A light presentation, for a picture that is navy itself; navy by default, as on the sign-in screens. */
  light?: boolean;
  /** Cards rather than a form: a wider column. */
  wide?: boolean;
  /** Beside the display buttons, at the top right. */
  tools?: ReactNode;
  footer: ReactNode;
}
/** `help`: false on the help page itself. */
export function PageConnexion({ children, help = true }: { children: ReactNode; help?: boolean }) {
  const portal = PORTAILS[useContext(PortailContext)];
  return (
    <PagePresentation
      kicker={portal.kicker}
      headline={portal.headline}
      features={portal.features}
      tools={
        help && (
          <>
            <span>Besoin d&apos;aide ?</span> <Link to={portal.help.href}>{portal.help.label}</Link>
          </>
        )
      }
      footer={<PiedDePage variant="integre" note="Blocage 15 min après 5 échecs · Déconnexion après 30 min d'inactivité" />}
    >
      {children}
    </PagePresentation>
  );
}
/** The two sides of the public screens: what Legarec offers on the left, what to do on the right (sign-in, Android application). */
export function PagePresentation({ children, kicker, headline, features, pills = PILLS, visual, light, wide, tools, footer }: PagePresentationProps) {
  // Display choices are remembered on the device before login (no session yet), then kept in the profile.
  const [shown, show] = useAffichageAppareil();
  if (nativeHost())
    return (
      <PageApplication kicker={kicker} wide={wide} tools={tools}>
        {children}
      </PageApplication>
    );
  return (
    <div data-brand className={css.root}>
      <section aria-label="Présentation" className={css.intro} data-light={light || undefined} data-dark={light ? undefined : true}>
        <Marque size="lg" />
        <div className={css.pitch} data-visual={visual ? true : undefined}>
          <div className={css.headline}>
            <span className={css.kicker}>{kicker}</span>
            {/* The title of the page is the one of the form (h1); this line presents the portal. */}
            <p className={css.tagline}>{headline}</p>
          </div>
          <ul className={css.features}>
            {features.map((item) => (
              <li key={item.title}>
                <span className={css.featureIcon}>
                  <Icone icon={item.icon} size={18} color={light ? undefined : 'var(--or)'} />
                </span>
                <span className={css.featureText}>
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
          {visual && <div className={css.visual}>{visual}</div>}
        </div>
        <div className={css.pills}>
          {pills.map((pill, index) => (
            <span key={pill}>
              {index === 0 && <Icone icon="lock" size={12} color={light ? undefined : 'var(--or)'} />}
              {pill}
            </span>
          ))}
        </div>
      </section>
      <AnnonceDePage section={kicker} />
      <main className={css.side}>
        <div className={css.tools}>
          <BoutonsAffichage value={shown} onChange={show} />
          {tools}
        </div>
        <div className={css.center}>
          <div className={css.form} data-wide={wide || undefined}>
            {children}
          </div>
        </div>
        {footer}
      </main>
    </div>
  );
}

/**
 * The desktop application (24/12/2026; 25/12/2026, « Améliorer l'interface de connexion »): what is asked, in the frame of
 * the lock screen, without the presentation nor the foot of a site. The keyboard is in the first empty field from the start.
 */
function PageApplication({ children, kicker, wide, tools }: Pick<PagePresentationProps, 'children' | 'kicker' | 'wide' | 'tools'>) {
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const fields = main.current?.querySelectorAll<HTMLInputElement>('form input:not([type=checkbox], [type=radio])') ?? [];
    ([...fields].find((field) => !field.value) ?? fields[fields.length - 1])?.focus();
  }, []);
  return (
    <CadreMarine>
      <AnnonceDePage section={kicker} />
      <div className={cadre.place} data-wide={wide || undefined}>
        <main ref={main} className={cadre.panel}>
          {children}
        </main>
        <div data-dark className={cadre.foot}>
          {tools && <p>{tools}</p>}
          <p className={cadre.rules}>
            <Icone icon="lock" size={14} />
            <span>Blocage 15 min après 5 échecs · Déconnexion après 30 min d&apos;inactivité</span>
          </p>
        </div>
      </div>
    </CadreMarine>
  );
}
