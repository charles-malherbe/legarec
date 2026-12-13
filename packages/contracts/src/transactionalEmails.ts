import { z } from 'zod';

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): every e-mail of the kit `kits/emails-handlebars` and of
 * its additions that Legarec sends on its own, read only (the kit is copied without rewriting). Each is listed once, by
 * whom it reaches; its preview is rendered by the API with the data of the demonstration, never those of a real case.
 * The reminders by e-mail (`reminder-1` to `reminder-3`) are not listed: they are « Relance e-mail niveau 1 » to « 3 » of
 * the tab « Recouvrement ».
 */

/** The sender of every automatic e-mail, by Resend (decision of 13/12/2026: « Legarec », no longer « LEGAREC »). */
export const AUTOMATIC_SENDER = 'Legarec <ne-pas-repondre@mail.legarec.fr>';

export const TRANSACTIONAL_EMAIL_GROUPS = ['DEBTOR', 'CREDITOR', 'STAFF', 'SEVERAL'] as const;
export type TransactionalEmailGroup = (typeof TRANSACTIONAL_EMAIL_GROUPS)[number];
export const TRANSACTIONAL_EMAIL_GROUP_LABELS: Record<TransactionalEmailGroup, string> = {
  DEBTOR: 'Débiteurs',
  CREDITOR: 'Créanciers',
  STAFF: 'Collaborateurs',
  SEVERAL: 'Plusieurs destinataires',
};

/** Neither a reply nor a sender of one's own: the footer of the kit says « merci de ne pas y répondre ». */
const AUTOMATIC = { from: AUTOMATIC_SENDER, replies: 'Non acceptées : « merci de ne pas y répondre »' };

interface Entry {
  /** The template, in `apps/api/templates/emails/templates`. */
  id: string;
  name: string;
  group: TransactionalEmailGroup;
  /** Who receives it, in plain words. */
  to: string;
  /** When Legarec sends it; for one it does not send yet, what the kit has it for. */
  trigger: string;
  /** False: in the kit, but sent by nothing of Legarec yet. */
  sent: boolean;
  from: string;
  replies: string;
  attachment: string | null;
}
/** An e-mail of the list, its name kept as a literal: `TransactionalEmailId` names each one. */
const entry = <const Id extends string>(
  fields: Omit<Entry, 'id' | 'from' | 'replies' | 'attachment'> & { id: Id } & Partial<Pick<Entry, 'from' | 'replies' | 'attachment'>>,
): Entry & { id: Id } => ({ ...AUTOMATIC, attachment: null, ...fields });

/** By group, those sent first. */
export const TRANSACTIONAL_EMAILS = [
  entry({
    id: 'installment-reminder',
    name: 'Rappel d’échéance',
    group: 'DEBTOR',
    to: 'Adresse principale du dossier',
    trigger: 'Échéanciers › « Envoyer le rappel » (ou « Envoyer les rappels » pour une sélection) : la prochaine échéance d’un échéancier en cours.',
    sent: true,
  }),
  entry({
    id: 'debtor-new-message',
    name: 'Nouveau message du cabinet',
    group: 'DEBTOR',
    to: 'Adresse principale du dossier (entreprise)',
    trigger:
      'Un collaborateur répond au débiteur dans son espace (un avis par jour au plus ; un particulier est prévenu par SMS), ou envoie une proposition d’échéancier par Rédiger un courrier › « E-mail avec lien vers l’espace débiteur ». Rien du message : le bouton ouvre l’espace débiteur.',
    sent: true,
  }),
  entry({
    id: 'case-closed',
    name: 'Dossier soldé',
    group: 'DEBTOR',
    to: 'Adresse principale du dossier',
    trigger: 'Rédiger un courrier › « Attestation de solde » › « E-mail avec PDF joint », pour un dossier soldé.',
    sent: true,
    attachment: 'L’attestation de solde (PDF)',
  }),
  entry({
    id: 'plan-signature-code',
    name: 'Code de signature de l’échéancier',
    group: 'DEBTOR',
    to: 'Adresse choisie par le débiteur pour recevoir le code',
    trigger:
      'Le débiteur demande, dans son espace de paiement, un code pour signer l’échéancier proposé et choisit de le recevoir par e-mail (sinon par SMS). Le code n’est jamais dans l’objet.',
    sent: true,
  }),
  entry({
    id: 'plan-signed',
    name: 'Échéancier signé',
    group: 'DEBTOR',
    to: 'Adresse qui a reçu le code, sinon l’adresse principale du dossier',
    trigger: 'Juste après la signature de l’échéancier dans l’espace de paiement.',
    sent: true,
    attachment: 'L’échéancier signé (echeancier-signe.pdf)',
  }),
  entry({
    id: 'receipt',
    name: 'Quittance',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit après l’enregistrement d’un paiement. Aujourd’hui, la quittance se télécharge dans l’espace débiteur, sans e-mail.',
    sent: false,
  }),
  entry({
    id: 'cheque-bounced',
    name: 'Chèque impayé',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit quand un chèque revient impayé.',
    sent: false,
  }),
  entry({
    id: 'installment-missed',
    name: 'Échéance manquée',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit quand une échéance n’est pas réglée à sa date.',
    sent: false,
  }),
  entry({
    id: 'payment-plan-decision',
    name: 'Décision sur un échéancier',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit pour répondre à une demande d’échéancier, acceptée ou refusée.',
    sent: false,
  }),
  entry({
    id: 'debtor-request-received',
    name: 'Accusé de réception d’une demande',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit pour accuser réception d’une demande envoyée depuis l’espace débiteur.',
    sent: false,
  }),
  entry({
    id: 'creditor-invitation',
    name: 'Invitation à l’espace créancier',
    group: 'CREDITOR',
    to: 'La personne invitée dans l’espace créancier',
    trigger: 'Paramètres › Comptes utilisateurs › « + Créer un compte » pour un créancier, puis « Envoyer l’invitation ». Lien valable 72 heures.',
    sent: true,
  }),
  entry({
    id: 'creditor-password-reset',
    name: 'Réinitialisation du mot de passe (créancier)',
    group: 'CREDITOR',
    to: 'Le compte de l’espace créancier',
    trigger:
      '« Mot de passe oublié ? » sur la page de connexion de l’espace créancier, ou « Envoyer un lien de réinitialisation » sur la fiche du compte (dépannage). Lien valable 1 heure.',
    sent: true,
  }),
  entry({
    id: 'creditor-request',
    name: 'Une demande du cabinet vous attend',
    group: 'CREDITOR',
    to: 'Chaque compte actif de l’espace créancier',
    trigger:
      'Une demande envoyée depuis un dossier (« Demander au créancier », « Demander l’avis du créancier » d’un litige), ou celle de l’application après un courrier revenu (« Adresse à vérifier »). Rien du dossier : la demande se lit dans l’onglet « Demandes » de l’espace créancier.',
    sent: true,
  }),
  entry({
    id: 'creditor-request-contact',
    name: 'Demande du cabinet au contact principal',
    group: 'CREDITOR',
    to: 'Le contact principal du créancier',
    trigger: 'La même demande, quand l’espace du créancier n’a aucun compte actif : son texte et la référence du dossier, sans lien.',
    sent: true,
  }),
  entry({
    id: 'creditor-report-available',
    name: 'Rapport mensuel disponible',
    group: 'CREDITOR',
    to: 'Chaque compte actif de l’espace créancier',
    trigger:
      'Le jour de reporting de la convention du créancier, à partir de 8 h : le rapport du mois écoulé attend dans « Relevés et rapports ». Ni pièce jointe ni chiffre.',
    sent: true,
  }),
  entry({
    id: 'remittance-invoice',
    name: 'Reversement et facture',
    group: 'CREDITOR',
    to: 'Chaque compte actif de l’espace du créancier payé',
    trigger:
      'Facturation › Reversements › « Marquer comme versés » : le montant reversé et la facture de commission ; le détail attend dans l’espace créancier.',
    sent: true,
  }),
  entry({
    id: 'creditor-new-activity',
    name: 'Nouveau message ou nouvelle pièce',
    group: 'CREDITOR',
    to: 'Créancier',
    trigger: 'Prévu par le kit quand le cabinet ajoute un message ou une pièce au dossier d’un créancier.',
    sent: false,
  }),
  entry({
    id: 'import-report',
    name: 'Rapport d’import',
    group: 'CREDITOR',
    to: 'Créancier',
    trigger: 'Prévu par le kit après l’import d’un fichier de factures par le créancier.',
    sent: false,
  }),
  entry({
    id: 'payment-plan-approval-request',
    name: 'Accord sur un échéancier au-delà du seuil',
    group: 'CREDITOR',
    to: 'Créancier',
    trigger: 'Prévu par le kit pour demander l’accord du créancier sur un échéancier plus long que le seuil du cabinet.',
    sent: false,
  }),
  entry({
    id: 'staff-invitation',
    name: 'Invitation collaborateur',
    group: 'STAFF',
    to: 'Le collaborateur invité, à son adresse @legarec.fr',
    trigger: 'Paramètres › Comptes utilisateurs › « + Créer un compte » : part dès que la boîte e-mail OVH du collaborateur existe. Lien valable 72 heures.',
    sent: true,
  }),
  entry({
    id: 'staff-password-reset',
    name: 'Réinitialisation du mot de passe (collaborateur)',
    group: 'STAFF',
    to: 'Le collaborateur',
    trigger:
      '« Mot de passe oublié ? » sur la page de connexion, ou « Envoyer un lien de réinitialisation » sur la fiche d’un collaborateur (dépannage). Lien valable 1 heure.',
    sent: true,
  }),
  entry({
    id: 'staff-new-device',
    name: 'Connexion depuis un nouvel appareil',
    group: 'STAFF',
    to: 'Le collaborateur',
    trigger: 'Une connexion depuis un navigateur que le compte n’a encore jamais utilisé, jamais à la première connexion.',
    sent: true,
  }),
  entry({
    id: 'staff-2fa-enabled',
    name: 'Double authentification activée',
    group: 'STAFF',
    to: 'Le collaborateur',
    trigger: 'Un collaborateur active une application d’authentification ou une clé de sécurité (Mon compte › Sécurité et connexion).',
    sent: true,
  }),
  entry({
    id: 'delegation-changed',
    name: 'Délégation modifiée',
    group: 'STAFF',
    to: 'Le titulaire de la délégation (Responsable du recouvrement ou Développeur)',
    trigger: 'Un Directeur accorde ou retire une délégation technique ou administrative.',
    sent: true,
  }),
  entry({
    id: 'scheduled-report',
    name: 'Rapport programmé',
    group: 'STAFF',
    to: 'Chaque collaborateur choisi comme destinataire',
    trigger: 'Rapports › « Rapports programmés », à la fréquence choisie.',
    sent: true,
    attachment: 'Le rapport en PDF et ses chiffres en CSV',
  }),
  entry({
    id: 'ops-alert',
    name: 'Alerte d’exploitation',
    group: 'STAFF',
    to: 'Le Directeur (alertes de sécurité) ; un Développeur, sinon un Directeur (support)',
    trigger:
      'Une alerte de sécurité pour le Directeur (compte de l’équipe dépanné par un autre que son titulaire, échecs de connexion en masse au portail de paiement), ou une demande envoyée depuis Aide › « Contacter le support ».',
    sent: true,
  }),
  entry({
    id: 'staff-message',
    name: 'Message d’un collaborateur',
    group: 'SEVERAL',
    to: 'Débiteur, créancier ou autre correspondant d’un dossier',
    trigger:
      'Un collaborateur écrit ou répond depuis E-mails, ou envoie un lien de paiement ou le récapitulatif d’un appel : le texte est le sien, sous sa signature.',
    sent: true,
    from: 'La boîte e-mail OVH du collaborateur qui écrit (« Prénom NOM » <adresse@legarec.fr>), jamais Resend',
    replies: 'Acceptées : elles arrivent dans la boîte du collaborateur',
  }),
  entry({
    id: 'notifications-digest',
    name: 'Récapitulatif des notifications',
    group: 'SEVERAL',
    to: 'Créancier ou collaborateur',
    trigger: 'Prévu par le kit : un récapitulatif périodique des notifications.',
    sent: false,
  }),
  entry({
    id: 'email-verification',
    name: 'Vérification d’adresse e-mail',
    group: 'SEVERAL',
    to: 'Tout utilisateur',
    trigger: 'Prévu par le kit pour confirmer une nouvelle adresse e-mail.',
    sent: false,
  }),
] as const satisfies readonly Entry[];

export type TransactionalEmailId = (typeof TRANSACTIONAL_EMAILS)[number]['id'];
export const TRANSACTIONAL_EMAIL_IDS = TRANSACTIONAL_EMAILS.map((item) => item.id) as [TransactionalEmailId, ...TransactionalEmailId[]];
/** The kit's reminders: « Relance e-mail niveau 1 » to « 3 » of the tab « Recouvrement », not listed again here. */
export const REMINDER_EMAILS = ['reminder-1', 'reminder-2', 'reminder-3'] as const;

/** `GET /transactional-emails`: the catalogue, each with its subject as it leaves with the demonstration. */
export const transactionalEmail = z.strictObject({
  id: z.enum(TRANSACTIONAL_EMAIL_IDS),
  name: z.string(),
  group: z.enum(TRANSACTIONAL_EMAIL_GROUPS),
  to: z.string(),
  trigger: z.string(),
  sent: z.boolean(),
  from: z.string(),
  replies: z.string(),
  attachment: z.string().nullable(),
  subject: z.string(),
});
export type TransactionalEmail = z.infer<typeof transactionalEmail>;
export const transactionalEmailsData = z.strictObject({ items: z.array(transactionalEmail) });
/** `GET /transactional-emails/:id/preview`: the e-mail as it leaves, rendered with the demonstration and the values of the firm. */
export const transactionalEmailPreview = z.strictObject({ subject: z.string(), html: z.string() });
