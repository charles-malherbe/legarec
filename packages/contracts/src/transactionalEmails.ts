import { z } from 'zod';
import { templateCheck, templateImport, templateStatus } from './templates';

/**
 * « E-mails transactionnels » of Paramètres › Modèles (13/12/2026): every e-mail of the kit `kits/emails-handlebars` and of
 * its additions that Legarec sends on its own, read only (the kit is copied without rewriting). Each is listed once, by
 * whom it reaches; its preview is rendered by the API with the data of the demonstration, never those of a real case.
 * The reminders by e-mail (`reminder-1` to `reminder-3`) are not listed: they are « Relance e-mail niveau 1 » to « 3 » of
 * the tab « Recouvrement ». « Rappel avant échéance » (`reminder-0`, the firm's templates of 17/12/2026) is, sent by nothing yet.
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
    trigger:
      'Automatique (17/12/2026) : quelques jours avant chaque échéance d’un échéancier en cours (Paramètres › Règles et validations, « Rappel avant échéance », 3 jours par défaut), une fois par échéance. Aussi Échéanciers › « Envoyer le rappel » (ou « Envoyer les rappels » pour une sélection) : la prochaine échéance.',
    sent: true,
  }),
  entry({
    id: 'installment-missed',
    name: 'Échéance manquée',
    group: 'DEBTOR',
    to: 'Adresse principale du dossier',
    trigger:
      'Automatique (17/12/2026) : le lendemain d’une échéance impayée d’un échéancier en cours, une fois par échéance, avec la date limite de la tolérance avant défaut (Paramètres › Règles et validations).',
    sent: true,
  }),
  entry({
    id: 'debtor-new-message',
    name: 'Nouveau message du cabinet',
    group: 'DEBTOR',
    to: 'Adresse principale du dossier (entreprise)',
    trigger:
      'Un collaborateur répond au débiteur dans son espace (un avis par jour au plus ; un particulier est prévenu par SMS), ou prévient le débiteur d’un échéancier à signer (Échéanciers › « Prévenir le débiteur »). Rien du message : le bouton ouvre l’espace paiement.',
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
    id: 'reminder-0',
    name: 'Rappel avant échéance',
    group: 'DEBTOR',
    to: 'Débiteur (entreprise)',
    trigger:
      'Modèle du cabinet (17/12/2026) : les factures d’un dossier avant leur échéance. Aucune règle ne l’envoie encore (question 466 ; proposition : 5 jours avant l’échéance, dans le scénario par défaut). Ni code d’accès ni lien de paiement.',
    sent: false,
    replies: 'À décider avec son envoi (question 466) : le modèle invite à répondre',
  }),
  entry({
    id: 'receipt',
    name: 'Quittance',
    group: 'DEBTOR',
    to: 'Débiteur',
    trigger: 'Prévu par le kit après l’enregistrement d’un paiement. Aujourd’hui, la quittance se télécharge dans l’espace paiement, sans e-mail.',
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
    trigger: 'Prévu par le kit pour accuser réception d’une demande envoyée depuis l’espace paiement.',
    sent: false,
  }),
  entry({
    id: 'creditor-invitation',
    name: 'Invitation à l’espace créancier',
    group: 'CREDITOR',
    to: 'La personne invitée dans l’espace créancier',
    trigger: 'Paramètres › Comptes utilisateurs › « Créer un compte » pour un créancier, puis « Envoyer l’invitation ». Lien valable 72 heures.',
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
    trigger: 'Paramètres › Comptes utilisateurs › « Créer un compte » : part dès que la boîte e-mail OVH du collaborateur existe. Lien valable 72 heures.',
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
    id: 'contact-message',
    name: 'Message du formulaire du site',
    group: 'STAFF',
    to: 'L’adresse de réception choisie dans Paramètres techniques › Site vitrine (contact@legarec.fr)',
    trigger: 'Un visiteur de www.legarec.fr envoie le formulaire de contact, comme créancier ou comme débiteur.',
    sent: true,
    replies: 'Vers l’adresse du visiteur',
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

/**
 * The e-mails of security keep the text of the kit, whoever asks (question 459, by default): a password, an invitation, the
 * check of an address, the second factor, a new device, the code of signature of a plan. PostgreSQL keeps no version of theirs.
 */
export const SECURITY_EMAILS = [
  'staff-password-reset',
  'creditor-password-reset',
  'staff-invitation',
  'creditor-invitation',
  'email-verification',
  'staff-2fa-enabled',
  'staff-new-device',
  'plan-signature-code',
] as const satisfies readonly TransactionalEmailId[];
export const isSecurityEmail = (id: string) => (SECURITY_EMAILS as readonly string[]).includes(id);
/**
 * The e-mails the firm wrote in React Email only (17/12/2026), with no Handlebars file in the kit: nothing to download, nothing
 * to publish in their place until the templates become text zones (lot 4).
 */
export const FIRM_ONLY_EMAILS = ['reminder-0'] as const satisfies readonly TransactionalEmailId[];
export const isFirmOnlyEmail = (id: string) => (FIRM_ONLY_EMAILS as readonly string[]).includes(id);
/** Changed by the firm (request of the user, 13/12/2026, lot H3): every e-mail of the list but those of security. */
export const isEditableEmail = (id: string) => TRANSACTIONAL_EMAIL_IDS.includes(id as TransactionalEmailId) && !isSecurityEmail(id) && !isFirmOnlyEmail(id);
/** The versions of an e-mail are kept with those of the templates, under `email:<name of the kit>`. */
export const EMAIL_TEMPLATE_PREFIX = 'email:';
export const emailTemplateCode = (id: string) => `${EMAIL_TEMPLATE_PREFIX}${id}`;
/**
 * The subjects of the additions outside the kit, written as those of `subjects.json`: the file of each e-mail carries its
 * subject, so that the firm changes both at once. The message of a colleague takes the subject the colleague writes.
 */
export const ADDITION_SUBJECTS: Readonly<Record<string, string>> = {
  'scheduled-report': 'Rapport programmé : {{report.title}}',
  'creditor-report-available': 'Votre rapport mensuel est disponible : {{report.month_label}}',
  'creditor-request': 'Une demande du cabinet vous attend dans votre espace',
  'creditor-request-contact': 'Une demande du cabinet sur votre dossier {{request.reference}}',
  'contact-message': 'Site internet : {{contact.title}}',
  'plan-signature-code': 'Votre code de signature : dossier {{case.reference}}',
  'plan-signed': 'Échéancier signé : dossier {{case.reference}}',
  'staff-message': '{{message.subject}}',
};

/** The first line of the file of an e-mail: its subject, in a comment of Handlebars, which renders nothing. */
const SUBJECT_LINE = /^\uFEFF?\{\{!--[ \t]*Objet[ \t]*:([\s\S]*?)--\}\}[ \t]*(?:\r?\n|$)/u;
/** The file the firm downloads and imports: the subject on its first line, then the body of the kit, unchanged. */
export const emailFile = (subject: string, body: string) => `{{!-- Objet : ${subject} --}}\n${body}`;
/** The subject and the body of a file; `subject` is null when its first line does not give one. */
export function splitEmailFile(source: string): { subject: string | null; body: string } {
  const found = SUBJECT_LINE.exec(source);
  return found ? { subject: found[1]!.trim(), body: source.slice(found[0].length) } : { subject: null, body: source };
}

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
  /** False for an e-mail of security: the text of the kit, whoever asks. */
  editable: z.boolean(),
  /** The version in service: 1, the kit, until the firm publishes one. */
  version: z.number().int().positive(),
  /** Where its next version stands: none (`PUBLISHED`), imported or restored, or waiting for the validation. */
  status: templateStatus,
});
export type TransactionalEmail = z.infer<typeof transactionalEmail>;
export const transactionalEmailsData = z.strictObject({ items: z.array(transactionalEmail) });
/**
 * `GET /transactional-emails/:id`: an e-mail and its versions (lot H3), as a template of « Recouvrement »: the file of the
 * version in service (`source`: its subject on the first line, then its body), the file imported and its checks, who may
 * import and validate, the history. `fields`: what its file may name, beside `config.*`.
 */
export const transactionalEmailDetail = transactionalEmail.extend({
  date: z.string(),
  author: z.string(),
  fileName: z.string(),
  fileSize: z.string(),
  source: z.string(),
  fields: z.array(z.string()),
  pending: templateImport.nullable(),
  canImport: z.boolean(),
  canValidate: z.boolean(),
  validator: z.string(),
  versions: z.array(z.object({ number: z.number().int(), what: z.string(), who: z.string(), state: z.enum(['PUBLISHED', 'ARCHIVED']) })),
});
export type TransactionalEmailDetail = z.infer<typeof transactionalEmailDetail>;
/** `GET /transactional-emails/:id/preview?version=`: the version in service (by default), the file waiting, or an earlier one. */
export const transactionalEmailPreviewQuery = z.object({
  version: z
    .union([z.enum(['current', 'pending']), z.coerce.number().int().positive().max(100_000)])
    .catch('current')
    .default('current'),
});
/** `GET /transactional-emails/:id/preview`: the e-mail as it leaves, rendered with the demonstration and the values of the firm. */
export const transactionalEmailPreview = z.strictObject({ subject: z.string(), html: z.string() });
/** `POST /transactional-emails/:id/draft` (14/12/2026): the text of the editor checked as an import, and its preview once accepted; nothing kept. */
export const transactionalEmailDraft = z.object({ accepted: z.boolean(), checks: z.array(templateCheck), preview: transactionalEmailPreview.nullable() });
export type TransactionalEmailDraft = z.infer<typeof transactionalEmailDraft>;
