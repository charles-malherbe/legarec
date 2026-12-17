import { ROLE_LABELS, UNIQUE_ROLES, type Delegation, type Role } from './roles';
import type { SettingTable } from './settings';

/**
 * Paramètres › Rôles et permissions (13/12/2026): who may do what, as the API enforces it — the access rule of each route
 * (`apps/api/src/modules/**`), the functions of PostgreSQL and the access matrix (`apps/api/test/matrix.ts`). When a cell
 * and the API disagree, the cell is wrong. `permissions.test.ts` checks the cells against the rules of `roles.ts`.
 */

/** `limited`: on a part only, said by the words of the cell (« Ses dossiers », « Lecture »…). */
export type PermissionAccess = 'yes' | 'limited' | 'delegated' | 'no';
export interface Permission {
  access: PermissionAccess;
  text: string;
  /** A precision under the words: which delegation, what stays out of it. */
  detail?: string;
}
/** The roles of the espace, in the order of the columns of the mockup. */
export const PERMISSION_ROLES = ['DEVELOPER', 'DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] as const satisfies readonly Role[];
export type PermissionRole = (typeof PERMISSION_ROLES)[number];
export interface PermissionRow {
  action: string;
  /** A precision under the action, true for every role. */
  detail?: string;
  rights: Record<PermissionRole, Permission>;
}
export interface PermissionGroup {
  id: string;
  title: string;
  rows: PermissionRow[];
}

const right = (access: PermissionAccess, text: string, detail?: string): Permission => (detail ? { access, text, detail } : { access, text });
const yes = (text = 'Oui', detail?: string) => right('yes', text, detail);
const limited = (text: string, detail?: string) => right('limited', text, detail);
const delegated = (detail?: string, text = 'Par délégation') => right('delegated', text, detail);
const no = (detail?: string) => right('no', 'Non', detail);
const row = (action: string, [developer, director, manager, officer]: [Permission, Permission, Permission, Permission], detail?: string): PermissionRow => ({
  action,
  ...(detail ? { detail } : {}),
  rights: { DEVELOPER: developer, DIRECTOR: director, COLLECTION_MANAGER: manager, CLAIMS_OFFICER: officer },
});

/** The cases of the Responsable du recouvrement: his own, those of the officers and those without officer. */
const TEAM = 'Équipe et sans gestionnaire';
const OWN = 'Ses dossiers';
/** The Developer under the administrative delegation, on the cases (questions 275 and 410, 11/12/2026). */
const AS_MANAGER = 'comme le Responsable, jamais ceux d’un Directeur';
const NEVER_DELEGATED = 'même par délégation';

export const PERMISSION_GROUPS: readonly PermissionGroup[] = [
  {
    id: 'configuration',
    title: 'Configuration',
    rows: [
      row('Consulter les Paramètres techniques et le journal d’audit', [yes(), yes(), no(), no()]),
      row('Modifier la configuration technique (intégrations, secrets et clés, boîtes OVH, postes 3CX, maintenance)', [
        delegated('technique'),
        yes(),
        no(),
        no(),
      ]),
      row(
        'Paramètres du cabinet et seuil des échéanciers',
        [delegated(), yes(), delegated(), no()],
        'Les modifier, taux d’intérêt compris ; tous les rôles les consultent.',
      ),
      // Question 116: the identity, the dedicated account and the mode of the letters, never under a delegation.
      row('Identifiants du cabinet, compte dédié et mode des courriers', [no(), yes(), no(), no()], 'Jamais par délégation.'),
      row('Valider les modèles de documents', [delegated(), yes(), delegated(), no()], 'Importer et soumettre une version : Directeur et Responsable.'),
    ],
  },
  {
    id: 'team',
    title: 'Équipe et comptes',
    rows: [
      row(
        'Inviter, désactiver ou changer le rôle d’un compte',
        [delegated('sans les comptes des créanciers'), yes(), delegated(), no()],
        'Jamais un compte de Directeur ; seul un Directeur en invite un.',
      ),
      row('Dépanner un compte (lien de réinitialisation, déblocage, double authentification)', [
        delegated('technique ou administrative ; jamais un créancier'),
        yes(),
        delegated('jamais un Directeur'),
        no(),
      ]),
      row('Donner ou retirer une délégation', [no(), yes(), no(), no()]),
    ],
  },
  {
    id: 'creditors',
    title: 'Créanciers',
    rows: [
      row(
        'Gérer les créanciers (clients)',
        [delegated(undefined, 'Lecture, par délégation'), yes(), yes(), limited('Lecture')],
        'Créer, modifier, déposer la convention de mandat.',
      ),
      row(
        'Comptes bancaires des créanciers',
        [no(NEVER_DELEGATED), yes(), delegated(), no()],
        'Saisir, confirmer ou afficher en entier l’IBAN de reversement.',
      ),
      // Question 431: never the Developer, whatever his delegation.
      row('Rédiger et envoyer le rapport mensuel au créancier', [no(NEVER_DELEGATED), yes(), delegated(), no()]),
    ],
  },
  {
    id: 'cases',
    title: 'Dossiers',
    rows: [
      row('Voir les dossiers', [delegated(AS_MANAGER), yes('Tous'), limited(TEAM), limited(OWN)]),
      row(
        'Traiter un dossier (relances, notes, appels)',
        [delegated(AS_MANAGER), limited(OWN), limited(TEAM), limited(OWN)],
        'Aussi messages, SMS, documents, paiements et contentieux.',
      ),
      row('Ouvrir un dossier ou valider un dépôt de créancier', [no(), yes(), yes(), no()], 'Import en lot (CSV ou Excel) : Directeur seul.'),
      row('Affecter les dossiers aux gestionnaires', [delegated(), yes(), delegated(), no()]),
    ],
  },
  {
    id: 'approvals',
    title: 'Validations',
    rows: [
      row('Proposer un échéancier', [delegated(AS_MANAGER), limited(OWN), limited(TEAM), limited(OWN)]),
      // Question 86: the Responsable validates; a plan on a case of a Director goes straight to the creditor.
      row(
        'Valider un échéancier, une remise ou un abandon de créance',
        [no(), limited(OWN), yes(), no()],
        'Un échéancier au-delà de la durée maximale sans validation, avant l’accord du créancier.',
      ),
    ],
  },
  {
    id: 'steering',
    title: 'Pilotage et exports',
    rows: [
      row('Tableau de bord et rapports (encaissements, taux de recouvrement)', [no(), yes('Tout le cabinet'), limited('Son équipe'), limited(OWN)]),
      row(
        'Exporter les listes (CSV)',
        [delegated('Débiteurs et échanges'), yes('Tout le cabinet'), limited(TEAM), limited(OWN)],
        'Débiteurs, échanges, tableau de bord, rapports, équipe : chacun exporte ce qu’il voit.',
      ),
      row('Exporter les journaux d’audit et de l’IA', [yes(), yes(), no(), no()]),
    ],
  },
  {
    id: 'billing',
    title: 'Facturation et RGPD',
    rows: [
      row('Facturation et reversements', [delegated(), yes(), delegated(), no()]),
      // Comptabilité (17/12/2026): the rights of Facturation; the switch-over of the commission, the Director alone.
      row('Comptabilité : commission mensuelle et banque', [delegated(), yes(), delegated(), no()]),
      row('Date de bascule de la commission', [no(), yes(), no(), no()], 'Jamais par délégation.'),
      row('Registre des données personnelles (RGPD)', [delegated(), yes(), delegated(), no()]),
      // Question 248.
      row('Effacer les données d’un débiteur (RGPD)', [no(), yes(), no(), no()], 'Jamais par délégation.'),
    ],
  },
];

/** How to read a cell, by its kind. */
export const PERMISSION_LEGEND: Record<PermissionAccess, { term: string; text: string }> = {
  yes: { term: 'Oui', text: 'Droit propre du rôle, sur tout ce que couvre la ligne.' },
  limited: {
    term: 'Périmètre',
    text: 'Sur une partie seulement, écrite dans la case : « Ses dossiers » (ceux qui lui sont attribués), « Équipe et sans gestionnaire » ou « Son équipe » (ceux du Responsable, des gestionnaires et les dossiers sans gestionnaire), « Lecture » (consulter sans modifier).',
  },
  delegated: {
    term: 'Par délégation',
    text: 'Droit du Directeur, ouvert tant que sa délégation est active : l’action est faite pour son compte, avec le bandeau « Pour le compte du Directeur » et les deux noms dans l’historique. Retirée, le droit disparaît.',
  },
  no: { term: 'Non', text: 'Jamais : le serveur refuse l’action, même sans passer par l’écran.' },
};

/** What each role is for: the words of the mockup (Réglages, « Rôles et permissions »); the creditor's, new. */
export const ROLE_MISSIONS: Record<Role, string> = {
  DEVELOPER: 'Administration technique de la plateforme.',
  DIRECTOR: 'Pilotage global et décisions stratégiques.',
  COLLECTION_MANAGER: 'Encadrement de l’équipe et validation des actions sensibles.',
  CLAIMS_OFFICER: 'Traitement des dossiers au quotidien.',
  CREDITOR: 'Suivi de ses dossiers confiés au cabinet, dans son propre espace.',
};
/** The cases each role reads and handles (CLAUDE.md, « Rôles »; questions 275 and 410). */
export const ROLE_CASES: Record<Role, string> = {
  DEVELOPER:
    'Aucun, sauf avec la délégation administrative : les dossiers sans gestionnaire, des gestionnaires et du Responsable, traités comme le Responsable, jamais ceux d’un Directeur.',
  DIRECTOR: 'Lit tous les dossiers, agit sur les siens.',
  COLLECTION_MANAGER: 'Les siens, ceux des gestionnaires et les dossiers sans gestionnaire.',
  CLAIMS_OFFICER: 'Les siens.',
  CREDITOR: 'Ses propres dossiers seulement.',
};

/** How many accounts a role may have: a single Responsable du recouvrement, several of each other role (07/12/2026). */
export function roleHolders(role: Role): string {
  if (UNIQUE_ROLES.includes(role)) return 'Un seul compte';
  return role === 'CREDITOR' ? 'Un ou plusieurs comptes par créancier' : 'Un ou plusieurs comptes';
}

/** What each delegation of the Director opens (CLAUDE.md, « Rôles »; questions 248, 275, 410 and 431). */
export const DELEGATION_SCOPES: Record<Delegation, { title: string; to: string; text: string; byRole: { role: Role; text: string }[] }> = {
  TECHNICAL: {
    title: 'Technique',
    to: 'Au Développeur',
    text: 'Modifier les Paramètres techniques (intégrations, secrets et clés, boîtes OVH, postes 3CX, maintenance) ; support des comptes.',
    byRole: [],
  },
  ADMINISTRATIVE: {
    title: 'Administrative',
    to: 'Au Responsable du recouvrement et au Développeur',
    text: 'La même pour les deux : équipe et comptes, Paramètres du cabinet (hors identifiants et compte dédié), modèles, taux d’intérêt, facturation et reversements, registre RGPD, attribution des dossiers.',
    byRole: [
      { role: 'COLLECTION_MANAGER', text: 'aussi les comptes bancaires des créanciers et le rapport mensuel au créancier.' },
      {
        role: 'DEVELOPER',
        text: 'aussi les dossiers sans gestionnaire, des gestionnaires et du Responsable, lus et traités comme le Responsable, jamais ceux d’un Directeur ; les créanciers en lecture, jamais leurs comptes bancaires ni les comptes de leur espace.',
      },
    ],
  },
};

/** True of both delegations. */
export const DELEGATION_RULES = [
  'Données par l’un des Directeurs, elles valent pour tout le cabinet tant qu’un Directeur reste actif ; tout Directeur peut les retirer.',
  'Le délégué agit pour le compte du Directeur : bandeau « Pour le compte du Directeur », deux noms dans l’historique.',
  'L’effacement des données d’un débiteur reste au Directeur seul.',
] as const;

/** The creditor, on its own portal (Mes dossiers, Demandes, Déposer des créances, Reversements, Relevés et rapports). */
export const CREDITOR_PORTAL = 'partenaires.legarec.fr';
export const CREDITOR_RIGHTS = [
  'Se connecte sur partenaires.legarec.fr, son propre espace, jamais dans celui des collaborateurs.',
  'Ne voit que ses propres dossiers : le serveur filtre chaque réponse.',
  'Suit ses dossiers, ses reversements, ses relevés et rapports mensuels, les factures et avoirs du cabinet.',
  'Dépose des créances (une facture PDF, ou un lot CSV ou Excel) : elles attendent dans « Dépôts à valider » le Directeur ou le Responsable du recouvrement.',
  'Répond aux demandes du cabinet (une pièce, un accord, une précision) et donne son accord aux échéanciers longs, après la validation du Responsable du recouvrement.',
  'Son compte est créé par le Directeur ou, par délégation, par le Responsable du recouvrement ; jamais par le Développeur.',
] as const;
/** The note of the section, for whoever reads it without the page (`GET /staff/settings/firm/roles`). */
export const CREDITOR_NOTE = 'Les créanciers se connectent sur partenaires.legarec.fr et ne voient que leurs propres dossiers.';

export const PERMISSIONS_DESCRIPTION =
  'Plusieurs comptes peuvent avoir le rôle Directeur ou Développeur ; le Responsable du recouvrement est unique. « Par délégation » : droit du Directeur, actif tant que la délégation n’est pas retirée.';

/** A cell as one text: its words, then its precision. */
export const permissionText = (permission: Permission) => (permission.detail ? `${permission.text} (${permission.detail})` : permission.text);

/** The matrix as the plain table of a settings section, for the API and the simulations. */
export function permissionsTable(): SettingTable {
  return {
    id: 'permissions',
    title: 'Rôles et permissions',
    description: PERMISSIONS_DESCRIPTION,
    columns: ['Action', ...PERMISSION_ROLES.map((role) => ROLE_LABELS[role])],
    rows: PERMISSION_GROUPS.flatMap((group) => group.rows.map((item) => [item.action, ...PERMISSION_ROLES.map((role) => permissionText(item.rights[role]))])),
  };
}
