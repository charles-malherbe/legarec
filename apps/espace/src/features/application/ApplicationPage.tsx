import { Bouton, Information, PageConnexion } from '@legarec/ui';
import page from '@legarec/ui/PageConnexion.module.css';
import { useEffect, useState } from 'react';
import css from './ApplicationPage.module.css';

/** The page of the application in Google Play, for the button and for the QR code. */
export const GOOGLE_PLAY = 'https://play.google.com/store/apps/details?id=fr.legarec.espace';
/** The installers of the desktop application, in the version published on GitHub (docs/application-bureau.md). */
const RELEASE = 'https://github.com/charles-malherbe/legarec/releases/download/bureau-v1.0.18';
export const DESKTOP = { windows: `${RELEASE}/Legarec_1.0.18_x64-setup.exe`, mac: `${RELEASE}/Legarec_1.0.18_universal.dmg` };
const SUPPORT = 'support@legarec.fr';

/**
 * /app (24/12/2026; simplified on 26/12/2026): where a member of the team gets the applications of Legarec. No account
 * asked, no data. In the frame of the sign-in page, as its help, and one link away from it.
 */
export function ApplicationPage() {
  return (
    <PageConnexion pills={['Connexion chiffrée', 'Conforme RGPD']}>
      <div className={page.step}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la connexion" href="/connexion" layout={{ alignSelf: 'flex-start' }} />
        <div className={page.heading}>
          <h1>Applications Legarec</h1>
          <p>Réservées aux collaborateurs du cabinet.</p>
        </div>
        <section aria-labelledby="android" className={css.section}>
          <div className={css.row}>
            <div>
              <div className={css.title}>
                <h2 id="android">Téléphone Android</h2>
                <Information title="Téléphone Android">
                  <p>Android 8 et plus.</p>
                  <p>
                    Page introuvable sur Google Play ? Demandez votre invitation à{' '}
                    <a href={`mailto:${SUPPORT}?subject=Invitation%20%C3%A0%20l%E2%80%99application%20Android`}>{SUPPORT}</a>.
                  </p>
                </Information>
              </div>
              <p>Scannez le code avec votre téléphone.</p>
            </div>
            <CodeQr />
          </div>
          <Bouton full size="lg" icon="download" label="Télécharger sur Google Play" href={GOOGLE_PLAY} />
        </section>
        <section aria-labelledby="ordinateur" className={css.section}>
          <div className={css.title}>
            <h2 id="ordinateur">Ordinateur</h2>
            {/* The installers have no certificate of the firm yet (question 532): what each system says, and where to click. */}
            <Information title="Ordinateur">
              <p>Windows 10 et 11, macOS 12.3 et plus.</p>
              <p>Windows affiche un avertissement ? Cliquez sur «&nbsp;Informations complémentaires&nbsp;», puis «&nbsp;Exécuter quand même&nbsp;».</p>
              <p>Mac refuse l’ouverture ? Autorisez Legarec dans Réglages Système&nbsp;› Confidentialité et sécurité.</p>
            </Information>
          </div>
          <Bouton full variant="secondary" icon="windows" label="Télécharger pour Windows" href={DESKTOP.windows} />
          <Bouton full variant="secondary" icon="apple" label="Télécharger pour Mac" href={DESKTOP.mac} />
        </section>
      </div>
    </PageConnexion>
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
    <span className={css.code}>
      {svg && <img src={`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`} alt="QR code de la fiche Google Play" width={112} height={112} />}
    </span>
  );
}
