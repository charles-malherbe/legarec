import { Bouton, LienEmail, LienTelephone, PageConnexion } from '@legarec/ui';
import page from '@legarec/ui/PageConnexion.module.css';
import css from './HelpPage.module.css';

/**
 * Help of the creditors' portal, reachable without an account from the sign-in pages: the same page as the sign-in help of
 * the staff's portal (DECISIONS.md, 29/11/2026). Only what the sign-in screens and the rules of the firm already say.
 */
export function HelpPage() {
  return (
    <PageConnexion help={false}>
      <div className={page.step}>
        <Bouton variant="link" size="sm" icon="arrow-left" label="Retour à la connexion" href="/connexion" layout={{ alignSelf: 'flex-start' }} />
        <div className={page.heading}>
          <h1>Aide à la connexion</h1>
          <p>Les cas les plus fréquents, et qui peut vous dépanner.</p>
        </div>
        <section className={css.section}>
          <h2>Mot de passe oublié</h2>
          <p>
            Choisissez « Mot de passe oublié ? » sur la page de connexion : nous vous envoyons par e-mail un lien de réinitialisation, valable 1 heure. Le mot
            de passe compte au moins 12 caractères.
          </p>
        </section>
        <section className={css.section}>
          <h2>Compte bloqué</h2>
          <p>Après 5 tentatives échouées, le compte est bloqué pendant 15 minutes. Attendez la fin du blocage, ou réinitialisez votre mot de passe.</p>
        </section>
        <section className={css.section}>
          <h2>Invitation</h2>
          <p>
            L’e-mail d’invitation contient un lien valable 72 heures pour choisir votre mot de passe. Seul le dernier lien reçu fonctionne. Passé ce délai,
            demandez une nouvelle invitation au cabinet. Si la page dit que le lien a déjà servi, votre compte est activé : connectez-vous avec votre adresse
            e-mail et votre mot de passe.
          </p>
        </section>
        <section className={css.section}>
          <h2>Une demande du cabinet vous attend</h2>
          <p>
            L’e-mail « Une demande du cabinet vous attend dans votre espace » ne contient pas la demande, par confidentialité. Connectez-vous, puis ouvrez
            l’onglet « Demandes » : vous y lisez la demande et y répondez, pièces jointes comprises. Le nombre de demandes en attente de votre réponse s’affiche
            en pastille sur cet onglet.
          </p>
        </section>
        <section className={css.section}>
          <h2>Double authentification</h2>
          <p>
            Après le mot de passe, saisissez le code à 6 chiffres de votre application d’authentification. Téléphone perdu : utilisez l’un de vos codes de
            secours.
          </p>
        </section>
        <section className={css.section}>
          <h2>Toujours bloqué ?</h2>
          <p>
            Le cabinet peut vous aider : écrivez à <LienEmail address="recouvrement@legarec.fr" /> ou appelez le <LienTelephone number="01 87 88 02 98" />, du
            lundi au vendredi, 9 h – 19 h.
          </p>
        </section>
        <section className={css.section}>
          <h2>Page introuvable ou service indisponible</h2>
          <p>
            « Page introuvable » : le lien est ancien ou l’adresse a été mal recopiée ; « Retour au tableau de bord » vous ramène à vos dossiers. « Le service
            ne répond pas » : la page revient d’elle-même dès que le service répond. Si une référence s’affiche, donnez-la au cabinet : elle permet de retrouver
            l’incident.
          </p>
        </section>
        <section className={css.section}>
          <h2>Déconnexion automatique</h2>
          <p>Sans activité, un avertissement s’affiche au bout de 28 minutes, puis la session se ferme à 30 minutes.</p>
        </section>
        <section className={css.section}>
          <h2>Vous êtes collaborateur du cabinet ?</h2>
          <p>
            Votre espace est sur <a href="https://espace.legarec.fr">espace.legarec.fr</a>.
          </p>
        </section>
      </div>
    </PageConnexion>
  );
}
