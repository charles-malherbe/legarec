import { Bouton, PageConnexion } from '@legarec/ui';
import page from '@legarec/ui/PageConnexion.module.css';
import css from './HelpPage.module.css';

/**
 * Help of the creditors' portal, reachable without an account: in the frame of the sign-in pages, as the sign-in help of the
 * staff's portal and the legal pages (DECISIONS.md, 29/11/2026).
 */
export function HelpPage() {
  return (
    <PageConnexion help={false}>
      <div className={page.step}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la connexion" href="/connexion" layout={{ alignSelf: 'flex-start' }} />
        <div className={page.heading}>
          <h1>Aide de l’espace créancier</h1>
          <p>Les questions les plus fréquentes, et comment nous joindre.</p>
        </div>
        <section className={css.section}>
          <h2>Déposer des créances</h2>
          <p>Déposez une créance avec sa facture, ou un fichier CSV ou Excel avec une ligne par facture. Rien n’est créé avant votre confirmation.</p>
        </section>
        <section className={css.section}>
          <h2>Donner votre accord sur un échéancier</h2>
          <p>Quand un échéancier dépasse la durée prévue à votre mandat, une demande d’accord apparaît sur votre tableau de bord.</p>
        </section>
        <section className={css.section}>
          <h2>Nous joindre</h2>
          <p>Écrivez à recouvrement@legarec.fr en indiquant la référence du dossier, ou appelez le 01 87 88 02 98 du lundi au vendredi, 9 h – 19 h.</p>
        </section>
      </div>
    </PageConnexion>
  );
}
