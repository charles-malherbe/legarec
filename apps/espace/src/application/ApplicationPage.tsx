import { Bouton, Icone, PagePresentation, PiedDePage } from '@legarec/ui';
import { useEffect, useState } from 'react';
import css from './ApplicationPage.module.css';

const ESPACE = 'https://espace.legarec.fr';
/** The page of the application in Google Play, for the button and for the QR code. */
export const GOOGLE_PLAY = 'https://play.google.com/store/apps/details?id=fr.legarec.espace';

/** https://application.legarec.fr (24/12/2026): where a member of the team gets the Android application. No account, no data. */
export function ApplicationPage() {
  return (
    <PagePresentation
      kicker="Application de l’équipe Legarec"
      headline={
        <>
          L’espace Legarec,
          <br />
          sur votre téléphone.
        </>
      }
      features={[
        { icon: 'list-check', title: 'Priorités du jour', text: 'Actions à mener et sommes recouvrées, dès l’ouverture' },
        { icon: 'search', title: 'Débiteurs et créanciers', text: 'Recherche par nom, SIRET ou numéro de facture' },
        { icon: 'phone', title: 'Appel depuis la fiche', text: 'Le numéro s’ouvre dans le téléphone, prêt à composer' },
      ]}
      pills={['Données hébergées en France', 'Aucun dossier gardé sur le téléphone']}
      tools={
        <>
          <Bouton variant="secondary" size="sm" icon="screen" label="espace.legarec.fr" href={ESPACE} />
          <span className={css.help}>
            <span>Besoin d’aide ?</span> <a href="mailto:support@legarec.fr">support@legarec.fr</a>
          </span>
        </>
      }
      footer={<PiedDePage variant="integre" site={ESPACE} phone={false} />}
    >
      <header className={css.heading}>
        <span className={css.domain}>
          <Icone icon="lock" size={12} />
          application.legarec.fr
        </span>
        <h1>Application Android Legarec</h1>
        <p>Réservée aux collaborateurs du cabinet.</p>
      </header>
      <div className={css.get}>
        <div className={css.app}>
          <img src="/icon-192.png" alt="" width={60} height={60} className={css.icon} />
          <div className={css.about}>
            <strong>Legarec</strong>
            <span>Android 8 et plus</span>
            <span className={css.scan}>Scannez avec votre téléphone</span>
          </div>
          <CodeQr />
        </div>
        <Bouton full size="lg" icon="download" label="Disponible sur Google Play" href={GOOGLE_PLAY} />
      </div>
      <section aria-labelledby="installation" className={css.steps}>
        <h2 id="installation">Installation</h2>
        <ol>
          <li>Ouvrez la fiche Legarec sur Google Play.</li>
          <li>Touchez « Installer ».</li>
          <li>Connectez-vous avec votre compte de l’espace, puis le code à 6 chiffres s’il est demandé.</li>
        </ol>
      </section>
      <p className={css.iphone}>
        iPhone : prochainement. En attendant, ouvrez <a href={ESPACE}>espace.legarec.fr</a>
      </p>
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
