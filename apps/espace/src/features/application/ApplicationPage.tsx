import { Bouton, Icone, PagePresentation, Pastille, PiedDePage } from '@legarec/ui';
import { useEffect, useState } from 'react';
import css from './ApplicationPage.module.css';

/** The page of the application in Google Play, for the button and for the QR code. */
export const GOOGLE_PLAY = 'https://play.google.com/store/apps/details?id=fr.legarec.espace';
/** The installers of the desktop application (Tauri), once they are published: an address here turns its button on. */
const DESKTOP: { windows?: string; mac?: string } = {};

/** /app (24/12/2026): where a member of the team gets the applications of Legarec. No account asked, no data. */
export function ApplicationPage() {
  return (
    <PagePresentation
      kicker="Applications de l’équipe Legarec"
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
      pills={['Connexion chiffrée', 'Aucun dossier gardé sur le téléphone']}
      tools={
        <>
          <Bouton variant="secondary" size="sm" icon="screen" label="Ouvrir l’espace" href="/" />
          <span className={css.help}>
            <span>Besoin d’aide ?</span> <a href="mailto:support@legarec.fr">support@legarec.fr</a>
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
      <section aria-labelledby="android" className={css.app}>
        <div className={css.row}>
          <span className={css.mark}>
            <Icone icon="android" size={22} />
          </span>
          <div className={css.about}>
            <h2 id="android">Téléphone Android</h2>
            <span>Android 8 et plus</span>
            <span className={css.scan}>Scannez avec votre téléphone</span>
          </div>
          <CodeQr />
        </div>
        <Bouton full size="lg" icon="download" label="Télécharger sur Google Play" href={GOOGLE_PLAY} />
        <p>Connectez-vous ensuite avec votre compte de l’espace.</p>
      </section>
      <section aria-labelledby="apple" className={css.app}>
        <div className={css.row}>
          <span className={css.mark}>
            <Icone icon="apple" size={22} />
          </span>
          <div className={css.about}>
            <h2 id="apple">iPhone et iPad</h2>
            <span>Ouvrez l’espace dans votre navigateur.</span>
          </div>
          <Pastille label="En attente de développement" tone="warning" />
        </div>
      </section>
      <section aria-labelledby="desktop" className={css.app}>
        <div className={css.row}>
          <span className={css.mark}>
            <Icone icon="screen" size={22} />
          </span>
          <div className={css.about}>
            <h2 id="desktop">Ordinateur</h2>
            <span>Windows et Mac</span>
          </div>
          {!(DESKTOP.windows && DESKTOP.mac) && <Pastille label="En développement" tone="info" />}
        </div>
        <div className={css.systems}>
          <Bouton full variant="secondary" icon="windows" label="Télécharger pour Windows" href={DESKTOP.windows} soon={!DESKTOP.windows} />
          <Bouton full variant="secondary" icon="apple" label="Télécharger pour Mac" href={DESKTOP.mac} soon={!DESKTOP.mac} />
        </div>
      </section>
    </PagePresentation>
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
      {svg && <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="QR code de la fiche Google Play" width={96} height={96} />}
    </span>
  );
}
