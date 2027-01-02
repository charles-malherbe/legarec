import { nativeHost, toTelHref } from '@legarec/platform';
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { Link } from 'react-router';
import { useAffichageAppareil } from './affichage';
import { AnnonceDePage } from './AnnonceDePage';
import { BoutonsAffichage } from './BoutonsAffichage';
import { CadreMarine } from './CadreMarine';
import cadre from './CadreMarine.module.css';
import { DessinEmbleme } from './Logo';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { Marque } from './Marque';
import css from './PageConnexion.module.css';
import { PiedDePage } from './PiedDePage';

export type Portail = 'espace' | 'partenaires' | 'paiement';
/** Portal shown by the login screens; set once at the root of each app. */
export const PortailContext = createContext<Portail>('espace');
type Feature = { icon: IconName; title: string; text: string };
/** Help reachable without an account: the help of the creditors' portal, the sign-in help of the staff's portal. */
type Help = { href: string; label: string };
export const PORTAILS: Record<
  Portail,
  { domain: string; kicker: string; headline: string; title: string; text: string; help?: Help; note?: string; features: Feature[] }
> = {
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
  // The debtors have no account: the same frame as the two others (02/01/2027), the telephone as the only help.
  paiement: {
    domain: 'paiement.legarec.fr',
    kicker: 'Espace paiement',
    headline: 'Votre dossier, vos échanges et vos règlements, au même endroit.',
    title: 'Accéder à mon dossier',
    text: 'Avec l’identifiant et le code reçus',
    note: 'Blocage 15 min après 5 échecs',
    features: [
      { icon: 'sms', title: 'Échanger avec le cabinet', text: 'Messages, pièces et demandes sur votre dossier' },
      { icon: 'calendar', title: 'Demander un échéancier', text: 'Proposez un paiement en plusieurs fois' },
      { icon: 'euro', title: 'Payer par virement ou par chèque', text: 'Jamais de numéro de carte demandé' },
    ],
  },
};
/** The address to check before typing (that of a page, never of the desktop application), then the title of the portal. */
export function EnTeteConnexion({ id }: { id?: string }) {
  const portal = PORTAILS[useContext(PortailContext)];
  return (
    <div className={css.heading}>
      {!nativeHost() && (
        <span className={css.domain}>
          <Icone icon="lock" size={12} />
          {portal.domain}
        </span>
      )}
      <h1 id={id}>{portal.title}</h1>
      <p>{portal.text}</p>
    </div>
  );
}
const NOTE = "Blocage 15 min après 5 échecs · Déconnexion après 30 min d'inactivité";
const PILLS = ['Données hébergées en France', 'Conforme RGPD'];
/** `help`: false on the help page itself. `pills`: what is said at the foot of the presentation, the first one with the padlock. `wide`: a form with a row of boxes. */
export function PageConnexion({ children, help = true, pills = PILLS, wide }: { children: ReactNode; help?: boolean; pills?: string[]; wide?: boolean }) {
  const portal = PORTAILS[useContext(PortailContext)];
  const tools =
    help &&
    (portal.help ? (
      <>
        <span>Besoin d&apos;aide ?</span> <Link to={portal.help.href}>{portal.help.label}</Link>
      </>
    ) : (
      <>
        <span>Une question ?</span>{' '}
        <a href={toTelHref('01 87 88 02 98')} aria-label="Appeler Legarec au 01 87 88 02 98" className={css.phone}>
          01 87 88 02 98
        </a>
      </>
    ));
  // Display choices are remembered on the device before login (no session yet), then kept in the profile.
  const [shown, show] = useAffichageAppareil();
  if (nativeHost())
    return (
      <PageApplication kicker={portal.kicker} tools={tools}>
        {children}
      </PageApplication>
    );
  return (
    <div data-brand className={css.root}>
      <section aria-label="Présentation" className={css.intro} data-dark>
        {/* The emblem behind the presentation, as on the first page of www.legarec.fr (02/01/2027). */}
        <span aria-hidden className={css.watermark}>
          <DessinEmbleme />
        </span>
        <Marque size="lg" />
        <div className={css.pitch}>
          <div className={css.headline}>
            <span className={css.kicker}>{portal.kicker}</span>
            {/* The title of the page is the one of the form (h1); this line presents the portal. */}
            <p className={css.tagline}>{portal.headline}</p>
          </div>
          <ul className={css.features}>
            {portal.features.map((item) => (
              <li key={item.title}>
                <span className={css.featureIcon}>
                  <Icone icon={item.icon} size={18} color="var(--or)" />
                </span>
                <span className={css.featureText}>
                  <strong>{item.title}</strong>
                  <span>{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className={css.pills}>
          {pills.map((pill, index) => (
            <span key={pill}>
              {index === 0 && <Icone icon="lock" size={12} color="var(--or)" />}
              {pill}
            </span>
          ))}
        </div>
      </section>
      <AnnonceDePage section={portal.kicker} />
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
        <PiedDePage variant="integre" note={portal.note ?? NOTE} />
      </main>
    </div>
  );
}

/**
 * The desktop application (24/12/2026; 25/12/2026, « Améliorer l'interface de connexion »): what is asked, in the frame of
 * the lock screen, without the presentation nor the foot of a site. The keyboard is in the first empty field from the start.
 */
function PageApplication({ children, kicker, tools }: { children: ReactNode; kicker: string; tools: ReactNode }) {
  const main = useRef<HTMLElement>(null);
  useEffect(() => {
    const fields = main.current?.querySelectorAll<HTMLInputElement>('form input:not([type=checkbox], [type=radio])') ?? [];
    ([...fields].find((field) => !field.value) ?? fields[fields.length - 1])?.focus();
  }, []);
  return (
    <CadreMarine>
      <AnnonceDePage section={kicker} />
      <div className={cadre.place}>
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
