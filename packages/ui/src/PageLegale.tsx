import { Bouton } from './Bouton';
import { LienEmail, LienTelephone } from './Contact';
import { PageConnexion } from './PageConnexion';
import page from './PageConnexion.module.css';
import css from './PageLegale.module.css';
import { PiedDePage } from './PiedDePage';

type Section = [heading: string, text: string];

/** Approved by the firm. Bracketed values come from the firm. */
const PAGES: Record<'mentions' | 'confidentialite' | 'cookies', { title: string; intro: string; sections: Section[] }> = {
  mentions: {
    title: 'Mentions légales',
    intro: 'Qui édite ce site, qui l’héberge, et le cadre de l’activité du cabinet.',
    sections: [
      [
        'Éditeur',
        'Legarec, [FORME JURIDIQUE ET CAPITAL], cabinet de recouvrement amiable de créances pour le compte d’autrui. Siège : [ADRESSE DU CABINET]. SIREN : [SIREN]. RCS : [RCS]. TVA intracommunautaire : [N° TVA]. Téléphone : 01 87 88 02 98.',
      ],
      ['Directeur de la publication', '[DIRECTEUR DE LA PUBLICATION].'],
      ['Hébergeur', '[NOM DE L’HÉBERGEUR], [ADRESSE DE L’HÉBERGEUR]. Téléphone : [TÉLÉPHONE DE L’HÉBERGEUR].'],
      [
        'Activité',
        'Legarec exerce une activité de recouvrement amiable (articles L124-1 et R124-1 et suivants du Code des procédures civiles d’exécution). Le cabinet n’est ni commissaire de justice ni avocat et ne prend aucune mesure d’exécution forcée.',
      ],
      ['Propriété intellectuelle', 'Les textes, la marque et les éléments graphiques de ce site ne peuvent être repris sans autorisation.'],
    ],
  },
  confidentialite: {
    title: 'Confidentialité (RGPD)',
    intro: 'Comment Legarec traite vos données personnelles, et comment exercer vos droits.',
    sections: [
      [
        'Qui traite vos données',
        'Legarec traite les données des dossiers pour recouvrer à l’amiable les créances que ses clients lui confient. Il agit alors en sous-traitant du créancier, responsable du traitement (article 28 du RGPD). Legarec est responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
      ],
      [
        'Pourquoi et sur quelle base',
        'Pour les dossiers : l’intérêt légitime du créancier à recouvrer sa créance. Pour la comptabilité : les obligations légales du cabinet. Pour la sécurité et les enregistrements d’appels : l’intérêt légitime du cabinet à protéger ses services, former ses équipes et conserver la preuve de ses démarches.',
      ],
      [
        'Quelles données et d’où elles viennent',
        'Identité, coordonnées, factures, paiements, échanges et pièces du dossier. Elles sont transmises par le créancier, ou par vous lors de nos échanges. S’y ajoutent les enregistrements d’appels, lorsqu’ils sont annoncés, et les données de connexion : adresse IP, date, actions sensibles. Pour une entreprise, le cabinet consulte aussi les données publiques des registres des entreprises, Sirene et RNE (dénomination, adresse du siège, état administratif, dates de création et de cessation, forme juridique, activité, effectif et taille), et les annonces de procédures collectives publiées au BODACC (redressement, liquidation, sauvegarde). Pour une société débitrice, il garde aussi le nom et la qualité de ses représentants inscrits au registre, sans leur date de naissance, afin d’adresser ses courriers à la bonne personne ; seuls les collaborateurs du cabinet les voient.',
      ],
      [
        'À qui elles sont communiquées',
        'Au créancier, aux collaborateurs habilités du cabinet et à ses prestataires techniques (hébergement, courrier, e-mail, SMS, téléphonie) ; le cas échéant, à l’avocat ou au commissaire de justice choisi par le créancier. Fournisseur de l’assistance par IA : [FOURNISSEUR IA], hébergé dans l’Union européenne.',
      ],
      ['Transferts hors de l’Union européenne', '[PRESTATAIRES CONCERNÉS ET GARANTIES].'],
      [
        'Combien de temps',
        'Dossiers soldés ou irrécouvrables, avec leur historique : 5 ans après leur clôture, en archive à accès restreint. Factures, quittances, paiements, reversements et pièces comptables : 10 ans. Enregistrements et transcriptions d’appels, SMS non rattachés à un dossier et messages dont l’expéditeur n’a pas été vérifié : 6 mois. Journal des actions et journal de l’assistance par IA : 1 an. Fichiers de créances importés mais jamais confirmés : 30 jours. Annonces du BODACC : tant qu’un dossier les garde ou qu’un débiteur porte le SIREN concerné. Données des registres des entreprises : tant qu’un débiteur ou un créancier porte le SIREN concerné ; noms des représentants : tant qu’un débiteur le porte.',
      ],
      [
        'Suivi des e-mails et des courriers',
        'Pour chaque e-mail envoyé par le cabinet, son prestataire indique s’il a été remis, rejeté ou signalé comme indésirable ; une adresse rejetée ou signalée n’est plus utilisée et le dossier le mentionne. Le cabinet ne mesure ni l’ouverture de ses e-mails ni les clics sur leurs liens. Pour une lettre recommandée, La Poste et le prestataire de courrier indiquent son dépôt, sa présentation et sa distribution. Ces informations restent dans le dossier et suivent sa durée de conservation.',
      ],
      [
        'Consultation de l’espace de paiement',
        'Quand vous vous connectez à l’espace de paiement avec votre code d’accès, le cabinet note « Espace consulté le … », avec la date et l’heure, dans l’historique de chacun de vos dossiers ouverts, au plus une fois par jour. Cette mention, faite pour le compte du créancier, sert à savoir que vous avez pris connaissance de votre dossier ; seuls les collaborateurs du cabinet la voient, le créancier ne la voit pas. Elle suit la durée de conservation du dossier.',
      ],
      [
        'Assistance par intelligence artificielle',
        'Une assistance peut aider nos collaborateurs à résumer ou à rédiger. Elle ne prend aucune décision et n’envoie aucun message : un collaborateur relit et valide toujours.',
      ],
      [
        'Priorité des dossiers d’entreprises',
        'Un indicateur de risque, calculé par des règles simples (montant, ancienneté, promesses non tenues, procédure collective publiée au BODACC), peut aider à organiser le travail. Il est indicatif, n’existe ni pour les particuliers ni pour les entrepreneurs individuels, et n’entraîne aucune décision automatique.',
      ],
      [
        'Comptes des créanciers et des collaborateurs',
        'Identité, adresse e-mail, rôle et journal de connexion, pour l’accès au service et sa sécurité. Conservation : durée du compte ; journal : 1 an.',
      ],
      [
        'Vos droits',
        'Accès, rectification, effacement, limitation et opposition : dpo@legarec.fr. Une demande concernant un dossier est transmise au créancier. Vous pouvez saisir la CNIL (cnil.fr).',
      ],
    ],
  },
  cookies: {
    title: 'Cookies',
    intro: 'Les cookies déposés par ce site, et ce qu’ils gardent.',
    sections: [
      [
        'Cookies utilisés',
        'Seuls les cookies nécessaires à la connexion et à la sécurité sont déposés, sans consentement préalable (article 82 de la loi Informatique et Libertés). Aucune mesure d’audience, aucune publicité.',
      ],
      ['Durée', 'Ils disparaissent à la fin de votre session, ou après 30 jours si vous avez demandé à mémoriser votre appareil.'],
      ['Préférences d’affichage', 'Vos choix d’affichage (thème, confort de lecture) sont gardés dans votre navigateur et ne nous sont pas transmis.'],
    ],
  },
};

const CONTACT = 'Legarec, cabinet de recouvrement amiable, Paris · 01 87 88 02 98 · dpo@legarec.fr';

/** The year given by the user (26/12/2026); the ones after it follow by themselves. */
const CREDITS_YEAR = 2027;

/** The phone number and the e-mail addresses written in the texts become links (05/12/2026). */
const linked = (text: string) =>
  text
    .split(/(01 87 88 02 98|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/u)
    .map((part, index) =>
      index % 2 === 0 ? part : part.includes('@') ? <LienEmail key={index} address={part} /> : <LienTelephone key={index} number={part} />,
    );

/**
 * Public legal pages. `connexion`: inside the frame of the sign-in pages, laid out like « Aide à la connexion » (espace and
 * partenaires); otherwise a page of its own (paiement, whose sign-in has another frame).
 */
export function PageLegale({ page: name, homeHref = '/', connexion = false }: { page: keyof typeof PAGES; homeHref?: string; connexion?: boolean }) {
  const { title, intro, sections } = PAGES[name];
  const content = (
    <div className={page.step}>
      <Bouton
        variant="link"
        size="sm"
        icon="arrow-left"
        label={connexion ? 'Retour à la connexion' : 'Retour'}
        href={connexion ? '/connexion' : homeHref}
        layout={{ alignSelf: 'flex-start' }}
      />
      <div className={page.heading}>
        <h1>{title}</h1>
        <p>{intro}</p>
      </div>
      {sections.map(([heading, text]) => (
        <section key={heading} className={css.section}>
          <h2>{heading}</h2>
          <p>{linked(text)}</p>
        </section>
      ))}
      {/* Who made the site: here alone (26/12/2026, request of the user). */}
      {name === 'mentions' && (
        <section className={css.section}>
          <h2>Crédits</h2>
          <p>
            © {Math.max(CREDITS_YEAR, new Date().getFullYear())} Tous droits réservés | Site réalisé par{' '}
            <a
              href="https://charles-malherbe.com"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Charles MALHERBE, dans un nouvel onglet"
              className={css.credit}
            >
              Charles MALHERBE
            </a>
          </p>
        </section>
      )}
      <p className={css.contact}>{linked(CONTACT)}</p>
    </div>
  );
  if (connexion) return <PageConnexion>{content}</PageConnexion>;
  return (
    <div data-brand className={css.root}>
      <main className={css.main}>{content}</main>
      <PiedDePage />
    </div>
  );
}
