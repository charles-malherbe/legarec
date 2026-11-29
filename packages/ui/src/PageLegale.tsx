import { PageInfo, type InfoSection } from './PageInfo';

/** Approved by the firm, then simplified at its request (DECISIONS.md, 29/11/2026). Bracketed values come from the firm. */
const PAGES: Record<'mentions' | 'confidentialite' | 'cookies', { title: string; intro: string; sections: InfoSection[]; summary?: boolean }> = {
  mentions: {
    title: 'Mentions légales',
    intro: 'Qui édite ce site, qui l’héberge et ce que fait le cabinet.',
    sections: [
      {
        heading: 'Éditeur',
        rows: [
          ['Société', 'Legarec, [FORME JURIDIQUE ET CAPITAL]'],
          ['Siège', '[ADRESSE DU CABINET]'],
          ['SIREN', '[SIREN]'],
          ['RCS', '[RCS]'],
          ['TVA intracommunautaire', '[N° TVA]'],
          ['Téléphone', '01 87 88 02 98'],
          ['Directeur de la publication', '[DIRECTEUR DE LA PUBLICATION]'],
        ],
      },
      { heading: 'Hébergeur', text: '[HÉBERGEUR : nom, adresse, téléphone].' },
      {
        heading: 'Activité',
        text: 'Recouvrement amiable de créances pour le compte d’autrui (articles L124-1 et R124-1 et suivants du Code des procédures civiles d’exécution). Legarec n’est ni avocat ni commissaire de justice : il ne prend aucune mesure d’exécution forcée.',
      },
      { heading: 'Propriété intellectuelle', text: 'Les textes, la marque et les graphismes de ce site ne peuvent pas être repris sans autorisation.' },
    ],
  },
  confidentialite: {
    title: 'Confidentialité (RGPD)',
    intro: 'Ce que nous faisons de vos données, et vos droits.',
    summary: true,
    sections: [
      {
        heading: 'Qui est responsable',
        rows: [
          ['Les dossiers', 'Le créancier. Legarec agit pour lui, en sous-traitant (article 28 du RGPD).'],
          ['Comptabilité, sécurité, personnel et téléphonie du cabinet', 'Legarec.'],
        ],
      },
      {
        heading: 'Pourquoi, et sur quelle base',
        rows: [
          ['Recouvrer à l’amiable les créances confiées', 'Intérêt légitime du créancier'],
          ['Tenir la comptabilité', 'Obligation légale'],
          ['Protéger le service, former les équipes, garder la preuve des démarches (dont l’enregistrement des appels)', 'Intérêt légitime du cabinet'],
        ],
      },
      {
        heading: 'Quelles données',
        rows: [
          ['Dossier', 'Identité, coordonnées, factures, paiements, échanges et pièces, transmis par le créancier ou par vous'],
          ['Appels', 'Enregistrements, toujours annoncés'],
          ['Connexion', 'Adresse IP, date, actions sensibles'],
          ['Comptes des créanciers et des collaborateurs', 'Identité, e-mail, rôle, journal de connexion'],
        ],
      },
      {
        heading: 'Qui les reçoit',
        list: [
          'Le créancier.',
          'Les collaborateurs habilités du cabinet.',
          'Ses prestataires techniques : hébergement, courrier, e-mail, SMS, téléphonie.',
          'Si besoin, l’avocat ou le commissaire de justice choisi par le créancier.',
          'Assistance par IA : [FOURNISSEUR IA], hébergé dans l’Union européenne.',
        ],
        text: 'Transferts hors de l’Union européenne : [PRESTATAIRES CONCERNÉS ET GARANTIES].',
      },
      {
        heading: 'Combien de temps',
        rows: [
          ['Dossiers clos', '5 ans, en archive à accès restreint'],
          ['Pièces comptables', '10 ans'],
          ['Enregistrements d’appels', '6 mois'],
          ['Journal des actions et des connexions', '1 an'],
          ['Comptes', 'Tant qu’ils existent'],
        ],
      },
      {
        heading: 'Aucune décision automatique',
        list: [
          'Une IA peut aider nos collaborateurs à résumer ou à rédiger. Elle n’envoie rien : un collaborateur relit et valide toujours.',
          'Un indicateur de risque (montant, ancienneté, promesses non tenues) aide à organiser le travail sur les dossiers d’entreprises. Il n’existe pas pour les particuliers.',
        ],
      },
      {
        heading: 'Vos droits',
        text: 'Accès, rectification, effacement, limitation et opposition : écrivez à dpo@legarec.fr. Une demande sur un dossier est transmise au créancier. Vous pouvez aussi saisir la CNIL (cnil.fr).',
      },
    ],
  },
  cookies: {
    title: 'Cookies',
    intro: 'Ce que ce site garde dans votre navigateur.',
    sections: [
      {
        heading: 'Seulement les cookies nécessaires',
        text: 'Ils servent à la connexion et à la sécurité. Pas de mesure d’audience, pas de publicité : aucun consentement n’est donc demandé (article 82 de la loi Informatique et Libertés).',
      },
      {
        heading: 'Combien de temps',
        rows: [
          ['Cookies de connexion', 'Jusqu’à la fin de votre session, ou 30 jours si vous avez demandé à mémoriser votre appareil'],
          ['Préférences d’affichage (thème, confort de lecture)', 'Gardées dans votre navigateur, jamais envoyées au cabinet'],
        ],
      },
    ],
  },
};

/** Public legal pages. `connexion`: inside the frame of the sign-in pages (espace, partenaires); otherwise a page of its own (paiement). */
export function PageLegale({ page: name, homeHref = '/', connexion = false }: { page: keyof typeof PAGES; homeHref?: string; connexion?: boolean }) {
  const { title, intro, sections, summary } = PAGES[name];
  return (
    <PageInfo
      title={title}
      intro={intro}
      sections={sections}
      summary={summary}
      back={connexion ? { href: '/connexion', label: 'Retour à la connexion' } : { href: homeHref, label: 'Retour' }}
      connexion={connexion}
    />
  );
}
