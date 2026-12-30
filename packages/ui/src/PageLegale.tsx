import { legalNotice, sirenGroups, vatText, type LegalNotice } from '@legarec/contracts';
import { api } from '@legarec/platform';
import { useQuery } from '@tanstack/react-query';
import { Bouton } from './Bouton';
import { LienEmail, LienTelephone } from './Contact';
import { TexteIdentifiants } from './Identifiant';
import { PageConnexion } from './PageConnexion';
import page from './PageConnexion.module.css';
import css from './PageLegale.module.css';
import { PiedDePage } from './PiedDePage';

type Section = [heading: string, text: string];

/** Approved by the firm. Bracketed values come from the firm. */
const PAGES: Record<'mentions' | 'confidentialite' | 'cookies', { title: string; intro: string; sections: Section[] }> = {
  mentions: {
    title: 'Mentions légales',
    intro: 'Qui édite cette application web, qui l’héberge, et le cadre de l’activité du cabinet.',
    sections: [
      [
        'Activité',
        'Legarec exerce une activité de recouvrement amiable (articles L124-1 et R124-1 et suivants du Code des procédures civiles d’exécution). Le cabinet n’est ni commissaire de justice ni avocat et ne prend aucune mesure d’exécution forcée.',
      ],
      ['Propriété intellectuelle', 'Les textes, la marque et les éléments graphiques de cette application web ne peuvent être repris sans autorisation.'],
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
    intro: 'Les cookies déposés par cette application web, et ce qu’ils gardent.',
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

/** A sentence ends with one full stop, also after a value that brings its own (« S.A.R.L. »). */
const ended = (text: string) => (text.endsWith('.') ? text : `${text}.`);

/**
 * Who publishes and who hosts the site, from Paramètres › Cabinet, filled there from the SIREN (26/12/2026). A value the
 * firm has not typed yet keeps its name between brackets, as approved: never invented, and seen to be missing.
 */
export function editorSections(notice: LegalNotice): Section[] {
  const { name, legalForm, address, siren, rcs, vat, publisher, host, hostAddress, hostPhone } = notice;
  // The field may hold « RCS Paris 123 456 789 »: the label is not said twice.
  const registry = rcs === null ? 'RCS : [RCS]' : /RCS/iu.test(rcs) ? rcs : `RCS : ${rcs}`;
  return [
    [
      'Éditeur',
      [
        `${name ?? 'Legarec'}, ${legalForm ?? '[FORME JURIDIQUE ET CAPITAL]'}, cabinet de recouvrement amiable de créances pour le compte d’autrui`,
        `Siège : ${address ?? '[ADRESSE DU CABINET]'}`,
        `SIREN : ${siren === null ? '[SIREN]' : sirenGroups(siren)}`,
        registry,
        `TVA intracommunautaire : ${vat === null ? '[N° TVA]' : vatText(vat)}`,
        'Téléphone : 01 87 88 02 98',
      ]
        .map(ended)
        .join(' '),
    ],
    ['Directeur de la publication', ended(publisher ?? '[DIRECTEUR DE LA PUBLICATION]')],
    [
      'Hébergeur',
      `${ended(`${host ?? '[NOM DE L’HÉBERGEUR]'}, ${hostAddress ?? '[ADRESSE DE L’HÉBERGEUR]'}`)} ${ended(`Téléphone : ${hostPhone ?? '[TÉLÉPHONE DE L’HÉBERGEUR]'}`)}`,
    ],
  ];
}

const CONTACT = 'Legarec, cabinet de recouvrement amiable, Paris · 01 87 88 02 98 · dpo@legarec.fr';

/** The phone number and the e-mail addresses written in the texts become links (05/12/2026). */
const linked = (text: string) =>
  text
    .split(/(01 87 88 02 98|[\w.+-]+@[\w-]+(?:\.[\w-]+)+)/u)
    .map((part, index) =>
      index % 2 === 0 ? (
        <TexteIdentifiants key={index} text={part} />
      ) : part.includes('@') ? (
        <LienEmail key={index} address={part} />
      ) : (
        <LienTelephone key={index} number={part} />
      ),
    );

function Partie({ heading, text }: { heading: string; text: string }) {
  return (
    <section className={css.section}>
      <h2>{heading}</h2>
      <p>{linked(text)}</p>
    </section>
  );
}

function Editeur({ path }: { path: string }) {
  const { data, isPending } = useQuery({ queryKey: ['legal-notice'], queryFn: () => api(legalNotice, path), staleTime: 60_000 });
  if (data) return editorSections(data).map(([heading, text]) => <Partie key={heading} heading={heading} text={text} />);
  return (
    <section className={css.section} aria-busy={isPending}>
      <h2>Éditeur</h2>
      <p role="status">
        {isPending ? 'Chargement…' : linked('Ces informations ne peuvent pas être affichées pour le moment. Le cabinet vous les donne au 01 87 88 02 98.')}
      </p>
    </section>
  );
}

/**
 * Public legal pages. `connexion`: inside the frame of the sign-in pages, laid out like « Aide à la connexion » (espace and
 * partenaires); otherwise a page of its own (paiement, whose sign-in has another frame). `noticePath`: where the portal
 * reads its legal notice, its own prefix being already in the address of the API but on paiement.
 */
export function PageLegale({
  page: name,
  homeHref = '/',
  connexion = false,
  noticePath = '/legal-notice',
}: {
  page: keyof typeof PAGES;
  homeHref?: string;
  connexion?: boolean;
  noticePath?: string;
}) {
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
      {name === 'mentions' && <Editeur path={noticePath} />}
      {sections.map(([heading, text]) => (
        <Partie key={heading} heading={heading} text={text} />
      ))}
      {/* The credit of the maker of the sites, on this page only (asked by the user, 26/12/2026). Plain text: charles-malherbe.com
          does not answer; the name links there again once it does. */}
      {name === 'mentions' && (
        <section className={css.section}>
          <h2>Crédits</h2>
          <p>© {new Date().getFullYear()} Tous droits réservés. Application web réalisée par Charles MALHERBE</p>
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
