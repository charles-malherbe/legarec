import { Bouton, Icone, PagePresentation, Pastille, PiedDePage, type IconName } from '@legarec/ui';
import { useEffect, useId, useState, type ReactNode } from 'react';
import screen from './accueil-android.webp';
import css from './ApplicationPage.module.css';
import { deviceOf } from './device';

/** The page of the application in Google Play, for the button and for the QR code. */
export const GOOGLE_PLAY = 'https://play.google.com/store/apps/details?id=fr.legarec.espace';
/** The installers of the desktop application, in the version published on GitHub (docs/application-bureau.md). */
const RELEASE = 'https://github.com/charles-malherbe/legarec/releases/download/bureau-v1.0.3';
export const DESKTOP = { windows: `${RELEASE}/Legarec_1.0.3_x64-setup.exe`, mac: `${RELEASE}/Legarec_1.0.3_universal.dmg` };
const SUPPORT = 'support@legarec.fr';

/** /app (24/12/2026): where a member of the team gets the applications of Legarec. No account asked, no data. */
export function ApplicationPage() {
  const [device] = useState(() => deviceOf(navigator));
  const android = <Android key="android" mine={device === 'android'} />;
  const apple = <Apple key="apple" mine={device === 'apple'} />;
  return (
    <PagePresentation
      wide
      light
      kicker="Équipe Legarec"
      headline={
        <>
          L’espace Legarec,
          <br />
          sur tous vos appareils.
        </>
      }
      features={[
        { icon: 'list-check', title: 'Priorités du jour', text: 'Actions à mener et sommes recouvrées, dès l’ouverture' },
        { icon: 'search', title: 'Débiteurs et créanciers', text: 'Recherche par nom, SIRET ou numéro de facture' },
        { icon: 'phone', title: 'Appel depuis la fiche', text: 'Le numéro s’ouvre dans le téléphone, prêt à composer' },
      ]}
      visual={<img src={screen} width={204} height={453} alt="Accueil de l’application Android, avec des chiffres d’exemple" className={css.screen} />}
      pills={['Connexion chiffrée', 'Aucun dossier gardé sur le téléphone']}
      tools={
        <>
          <Bouton variant="secondary" size="sm" icon="screen" label="Ouvrir l’espace" href="/" />
          <span className={css.help}>
            <span>Besoin d’aide ?</span> <a href={`mailto:${SUPPORT}`}>{SUPPORT}</a>
          </span>
        </>
      }
      footer={<PiedDePage variant="integre" />}
    >
      <header className={css.heading}>
        <span className={css.domain}>
          <Icone icon="lock" size={12} />
          espace.legarec.fr/app
        </span>
        <h1>Applications Legarec</h1>
        <p>Réservées aux collaborateurs du cabinet.</p>
      </header>
      <div className={css.cards}>
        {device === 'apple' ? [apple, android] : [android, apple]}
        <Desktop mine={device === 'windows' || device === 'mac'} macFirst={device === 'mac'} />
      </div>
    </PagePresentation>
  );
}

function Android({ mine }: { mine: boolean }) {
  return (
    <Card icon="android" title="Téléphone Android" text="Android 8 et plus" mine={mine} aside={<CodeQr />}>
      <Bouton full size="lg" icon="download" label="Télécharger sur Google Play" href={GOOGLE_PLAY} />
      <p>
        Page introuvable ? Demandez votre invitation à <a href={`mailto:${SUPPORT}?subject=Invitation%20%C3%A0%20l%E2%80%99application%20Android`}>{SUPPORT}</a>
        .
      </p>
    </Card>
  );
}

function Apple({ mine }: { mine: boolean }) {
  return (
    <Card icon="apple" title="iPhone et iPad" mine={mine} aside={<Pastille label="En attente de développement" tone="warning" />}>
      <p>En attendant, dans Safari : Partager, puis «&nbsp;Sur l’écran d’accueil&nbsp;».</p>
    </Card>
  );
}

function Desktop({ mine, macFirst }: { mine: boolean; macFirst: boolean }) {
  const windows = <Installer key="windows" icon="windows" system="Windows" href={DESKTOP.windows} />;
  const mac = <Installer key="mac" icon="apple" system="Mac" href={DESKTOP.mac} />;
  return (
    <Card icon="screen" title="Ordinateur" text="Windows 10 et 11, macOS 12.3 et plus" mine={mine}>
      <div className={css.systems}>{macFirst ? [mac, windows] : [windows, mac]}</div>
      {/* The installers have no certificate of the firm yet (question 532): what each system says, and where to click. */}
      <p>«&nbsp;Windows a protégé votre ordinateur&nbsp;» : cliquez sur «&nbsp;Informations complémentaires&nbsp;», puis «&nbsp;Exécuter quand même&nbsp;».</p>
      <p>Mac : si l’ouverture est refusée, autorisez Legarec dans Réglages Système › Confidentialité et sécurité.</p>
    </Card>
  );
}

const Installer = ({ icon, system, href }: { icon: IconName; system: string; href: string }) => (
  <Bouton full variant="secondary" icon={icon} label={`Télécharger pour ${system}`} href={href} />
);

/** One device: `aside` stands at the right of the title, or under it when there is no room. */
function Card({
  icon,
  title,
  text,
  mine,
  aside,
  children,
}: {
  icon: IconName;
  title: string;
  text?: string;
  mine: boolean;
  aside?: ReactNode;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={css.card} data-mine={mine || undefined}>
      <div className={css.row}>
        <span className={css.mark}>
          <Icone icon={icon} size={22} />
        </span>
        <div className={css.about}>
          <h2 id={id}>{title}</h2>
          {text && <span>{text}</span>}
          {mine && <span className={css.mine}>Votre appareil</span>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Dark on white whatever the theme, as a camera wants it. Its place is kept while it is drawn; without it, the button is enough. */
function CodeQr() {
  const [svg, setSvg] = useState<string>();
  useEffect(() => {
    let here = true;
    void import('qrcode')
      .then(({ toString }) => toString(GOOGLE_PLAY, { type: 'svg', errorCorrectionLevel: 'M', margin: 2, color: { dark: '#001B4D', light: '#FFFFFF' } }))
      .then((drawn) => here && setSvg(drawn))
      .catch(() => undefined);
    return () => {
      here = false;
    };
  }, []);
  return (
    <span className={css.qr}>
      <span>Scannez avec votre téléphone</span>
      <span className={css.code}>
        {svg && <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="QR code de la fiche Google Play" width={112} height={112} />}
      </span>
    </span>
  );
}
