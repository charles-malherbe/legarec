import { PageInfo, type InfoSection } from '@legarec/ui';

/** Only what the sign-in screens and the rules of the firm already say. */
const SECTIONS: InfoSection[] = [
  {
    heading: 'Mot de passe oublié',
    steps: [
      'Cliquez sur « Mot de passe oublié ? » sur la page de connexion.',
      'Ouvrez le lien reçu par e-mail : il est valable 1 heure.',
      'Choisissez un mot de passe d’au moins 12 caractères.',
    ],
  },
  { heading: 'Compte bloqué', text: 'Après 5 essais manqués, le compte est bloqué 15 minutes. Attendez, ou réinitialisez votre mot de passe.' },
  { heading: 'Invitation', text: 'Le lien de l’e-mail d’invitation est valable 72 heures. Passé ce délai, demandez une nouvelle invitation.' },
  {
    heading: 'Double authentification',
    rows: [
      ['Après le mot de passe', 'Entrez le code à 6 chiffres de votre application, ou utilisez votre clé de sécurité'],
      ['Téléphone perdu', 'Utilisez un code de secours'],
      ['Rôle Développeur', 'Obligatoire'],
    ],
  },
  {
    heading: 'Toujours bloqué ?',
    text: 'Le Développeur du cabinet ou le Responsable du recouvrement peut débloquer votre compte ou votre double authentification. Pour le compte du Directeur, seul le Développeur peut le faire.',
  },
  { heading: 'Déconnexion automatique', text: 'Sans activité, un avertissement apparaît à 28 minutes. La session se ferme à 30 minutes.' },
  { heading: 'Vous êtes créancier ?', text: 'Connectez-vous sur partenaires.legarec.fr.' },
];

/**
 * Help for whoever cannot sign in, reachable without an account from the sign-in pages: the help centre itself needs a
 * session (DECISIONS.md, 27/11/2026). Laid out like the legal pages.
 */
export function SignInHelpPage() {
  return (
    <PageInfo
      title="Aide à la connexion"
      intro="Les problèmes de connexion les plus fréquents."
      sections={SECTIONS}
      back={{ href: '/connexion', label: 'Retour à la connexion' }}
      connexion
      help={false}
      dpo={false}
    />
  );
}
