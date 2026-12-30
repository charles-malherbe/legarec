import { DELEGATION_LABELS, INTERNAL_SECRETS, ROLE_LABELS, SERVICE_SECRETS, type Role } from '@legarec/contracts';

/**
 * Every sensitive action, with the French sentence of the audit screen. Values between braces come from the parameters,
 * which PostgreSQL limits to identifiers, dates, roles, technical names and short numbers: nothing typed by anyone.
 */
export const AUDIT_ACTIONS = {
  // Sign-in
  SIGNED_IN: 'Connexion réussie',
  SIGN_IN_REFUSED: 'Connexion refusée',
  WRONG_PORTAL: 'Connexion sur le mauvais portail',
  PASSWORD_ACCEPTED: 'Mot de passe accepté, double authentification attendue',
  SECOND_FACTOR_REFUSED: 'Code de double authentification refusé',
  ACCOUNT_LOCKED: 'Compte bloqué 15 minutes après 5 échecs',
  BACKUP_CODE_USED: 'Connexion avec un code de secours',
  PASSWORD_RESET_ASKED: 'Lien de réinitialisation demandé',
  PASSWORD_RESET: 'Mot de passe réinitialisé',
  ACCOUNT_ACTIVATED: 'Compte activé',
  // One's own account
  PROOF_GIVEN: 'Identité confirmée avant une action sensible',
  PROOF_REFUSED: 'Confirmation d’identité refusée',
  /** No longer written (11/12/2026): names the lines already kept. */
  NAME_CHANGED: 'Nom modifié dans Mon compte',
  PERSONAL_MOBILE_CHANGED: 'Mobile personnel modifié dans Mon compte',
  ALERT_PHONE_CHANGED: 'Mobile des alertes SMS modifié dans Mon compte',
  PASSWORD_CHANGED: 'Mot de passe modifié',
  PASSWORD_REFUSED: 'Mot de passe actuel refusé dans Mon compte',
  SECOND_FACTOR_ENABLED: 'Double authentification activée',
  SECOND_FACTOR_DISABLED: 'Double authentification désactivée',
  SESSIONS_CLOSED: 'Sessions fermées : {count}',
  // Lock screen of the espace (12/12/2026)
  UNLOCK_CODE_SET: 'Code de verrouillage choisi dans Mon compte',
  UNLOCK_CODE_REMOVED: 'Code de verrouillage retiré dans Mon compte',
  // One's own vault (24/12/2026): that a line was touched, never its site, its login nor its password.
  VAULT_ENTRY_ADDED: 'Élément ajouté à son coffre personnel',
  VAULT_ENTRY_CHANGED: 'Élément modifié dans son coffre personnel',
  VAULT_ENTRY_REVEALED: 'Élément ouvert dans son coffre personnel',
  VAULT_ENTRY_REMOVED: 'Élément supprimé de son coffre personnel',
  SESSION_LOCKED: 'Espace verrouillé',
  SESSION_UNLOCKED: 'Espace déverrouillé par le code',
  UNLOCK_REFUSED: 'Code de verrouillage refusé',
  // Accounts of the others
  MEMBER_INVITED: 'Invitation créée ({role})',
  INVITATION_CANCELLED: 'Invitation supprimée ({role})',
  INVITATION_LINK_HANDED: 'Lien d’activation tiré pour être remis en main propre ({role})',
  MEMBER_DISABLED: 'Compte désactivé ({role})',
  MEMBER_ENABLED: 'Compte réactivé ({role})',
  MEMBER_DELETED: 'Compte jamais utilisé supprimé ({role})',
  MEMBER_ANONYMIZED: 'Compte supprimé : désactivé et anonymisé ({role})',
  MEMBER_CHANGED: 'Compte modifié ({role})',
  MEMBER_ROLE_CHANGED: 'Rôle modifié : {from} → {to}',
  OWN_ROLE_CHANGED: 'Propre rôle modifié par le Directeur : {from} → {to}',
  MEMBER_EXTENSION_CHANGED: 'Poste 3CX modifié',
  MEMBER_LOGIN_CHANGED: 'Identifiant de connexion modifié ({role})',
  RESET_LINK_SENT: 'Lien de réinitialisation envoyé',
  SECOND_FACTOR_REQUIRED: 'Double authentification exigée',
  SECOND_FACTOR_RESET: 'Double authentification réinitialisée',
  ACCOUNT_UNLOCKED: 'Compte débloqué',
  DELEGATION_GIVEN: 'Délégation {delegation} redonnée',
  DELEGATION_WITHDRAWN: 'Délégation {delegation} retirée',
  LINK_DRAWN: 'Lien créé depuis le serveur',
  DIRECTOR_CREATED: 'Compte du Directeur créé depuis le serveur',
  // Creditors
  CREDITOR_CREATED: 'Créancier créé',
  CREDITOR_CHANGED: 'Fiche d’un créancier modifiée',
  // By the worker, from the register of companies (23/12/2026): blank fields only.
  CREDITOR_COMPLETED: 'Fiche d’un créancier complétée depuis le registre des entreprises',
  MANDATE_AMENDED: 'Avenant enregistré',
  CREDITOR_ACCOUNT_CHANGED: 'Compte de reversement enregistré',
  CREDITOR_ACCOUNT_CONFIRMED: 'Compte de reversement confirmé par téléphone',
  CREDITOR_IBAN_SHOWN: 'IBAN d’un créancier affiché',
  // Cases
  CASE_OPENED: 'Dossier ouvert',
  CASES_ASSIGNED: 'Dossiers attribués : {count}',
  /** Written by `app.note_consultation`: the case of someone else, once an hour (30/12/2026). */
  CASE_VIEWED: 'Dossier consulté sans y agir',
  REMINDERS_GROUPED: 'Relances groupées par e-mail mises en file : {count}',
  LETTERS_GROUPED: 'Courriers groupés mis en file (Rédaction) : {count}',
  SENDING_NOTED_SENT: 'Envoi incertain noté parti',
  SENDING_NOTED_NOT_SENT: 'Envoi incertain noté non parti',
  // Letters sent through MySendingBox outside Legarec (13/12/2026)
  LETTERS_IMPORT_ASKED: 'Import des courriers de MySendingBox demandé depuis le {since}',
  EMAILS_IMPORT_ASKED: 'Import des e-mails de Resend demandé depuis le {since}',
  LETTER_IMPORT_MATCHED: 'Courrier importé de MySendingBox rattaché au dossier',
  LETTER_IMPORT_UNMATCHED: 'Courrier importé de MySendingBox dissocié du dossier',
  LETTER_IMPORT_IGNORED: 'Courrier importé de MySendingBox ignoré',
  LETTER_IMPORT_RESTORED: 'Courrier importé de MySendingBox remis parmi ceux à rattacher',
  CONTACT_CAP_OVERRIDDEN: 'Relance par e-mail au-delà du plafond de contacts, motif sur l’envoi',
  EMAIL_FORWARDED_OUTSIDE: 'E-mail reçu transféré à une adresse hors du cabinet',
  SMS_STOP_LIFTED: 'STOP d’un numéro levé à la demande du débiteur',
  CASE_DEPOSITED: 'Créance déposée par un créancier : {count} factures',
  DEPOSIT_ACCEPTED: 'Créance déposée : dossier ouvert',
  DEPOSIT_REFUSED: 'Créance déposée : refusée',
  CLAIMS_IMPORTED: 'Import de créances par le Directeur : {count} dossiers ouverts',
  CASE_INVOICES_ADDED: 'Factures ajoutées à un dossier : {count}',
  // Debtors
  DEBTOR_SIGNED_IN: 'Connexion d’un débiteur',
  DEBTOR_ACCESS_BLOCKED: 'Accès d’un débiteur bloqué après dix codes faux',
  DEBTOR_ACCESS_ALERT: 'Accès débiteur : plus de 200 codes faux en une heure, adresses en cause suspendues 15 minutes',
  // Documents
  DOCUMENT_ATTACHED: 'Document importé et rattaché à un dossier',
  DOCUMENT_TO_FILE: 'Document importé, à classer',
  DOCUMENT_FILED: 'Document à classer rattaché à un dossier',
  DOCUMENT_SHARED: 'Document partagé au créancier',
  DOCUMENT_TRASHED: 'Document mis à la corbeille',
  DOCUMENT_RESTORED: 'Document restauré de la corbeille',
  DOCUMENT_DOWNLOADED: 'Document téléchargé hors de ses dossiers',
  SENDING_PROOF_READ: 'Preuve d’envoi consultée ou téléchargée',
  SEALED_LETTER_READ: 'Original d’un courrier avec code d’accès consulté',
  CALL_RECORDING_PLAYED: 'Enregistrement d’un appel écouté',
  CALL_TRANSCRIPT_READ: 'Transcription d’un appel lue',
  // Templates
  TEMPLATE_IMPORTED: 'Modèle importé',
  TEMPLATE_RESTORED: 'Version d’un modèle restaurée',
  TEMPLATE_SUBMITTED: 'Modèle soumis à validation',
  TEMPLATE_CANCELLED: 'Import d’un modèle annulé',
  TEMPLATE_PUBLISHED: 'Modèle publié',
  TEMPLATE_REJECTED: 'Modèle refusé',
  TEMPLATE_ADDED: 'Modèle ajouté',
  TEMPLATE_REMOVED: 'Modèle supprimé',
  TEMPLATE_HIDDEN: 'Modèle masqué',
  TEMPLATE_SHOWN: 'Modèle réaffiché',
  // The end of Handlebars (15/12/2026): each version of before, once, by the worker.
  TEMPLATE_CONVERTED: 'Version d’un modèle convertie en texte à champs',
  TEMPLATE_LEGACY_ARCHIVED: 'Version d’un modèle archivée : conditions ou boucles, non convertible en texte',
  BILLING_PDF_FROZEN: 'PDF d’un document de facturation émis avant le 15/12/2026 figé',
  REMINDER_SCENARIO_CREATED: 'Scénario de relance créé',
  REMINDER_SCENARIO_CHANGED: 'Scénario de relance modifié',
  REMINDER_SCENARIO_HIDDEN: 'Scénario de relance masqué',
  REMINDER_SCENARIO_SHOWN: 'Scénario de relance réaffiché',
  // Money
  PAYMENT_RECORDED: 'Paiement enregistré',
  PAYMENT_SETTLED: 'Paiement définitif, quittance émise',
  PAYMENT_BOUNCED: 'Chèque impayé enregistré',
  PLAN_ASKED: 'Échéancier demandé : {count} mensualités',
  PLAN_REFUSED: 'Échéancier de {months} mois refusé',
  PLAN_CREDITOR_APPROVED: 'Échéancier de {months} mois accepté par le créancier',
  PLAN_CREDITOR_REFUSED: 'Échéancier de {months} mois refusé par le créancier',
  PLAN_DEBTOR_ACCEPTED: 'Échéancier de {months} mois accepté par le débiteur',
  // « Signer l'échéancier » (question 449): never the code, the name typed nor the contact.
  PLAN_SIGNATURE_CODE_SENT: 'Code de signature d’un échéancier demandé par le débiteur',
  PLAN_SIGNATURE_REFUSED: 'Code de signature d’un échéancier refusé ({left} essais restants)',
  PLAN_SIGNED: 'Échéancier de {months} mois signé par le débiteur',
  PLAN_CANCELLED: 'Échéancier de {months} mois annulé',
  PLAN_REPLACED: 'Échéancier modifié : nouvelle version en {count} mensualités',
  // « Supprimer » a plan never signed (19/12/2026).
  PLAN_DISCARDED: 'Échéancier de {months} mois jamais signé supprimé',
  ECB_RATE_SAVED: 'Taux de la BCE saisi pour le semestre du {day}',
  LEGAL_RATE_SAVED: 'Taux légal des particuliers saisi pour le semestre du {day}',
  ECB_RATE_REMOVED: 'Taux de la BCE supprimé pour le semestre du {day}',
  LEGAL_RATE_REMOVED: 'Taux légal des particuliers supprimé pour le semestre du {day}',
  CONTACT_ADDED: 'Coordonnée d’un débiteur ajoutée',
  CONTACT_CHANGED: 'Coordonnée d’un débiteur modifiée',
  // Hunter.io, from 13 to 19/12/2026: nothing writes these lines any more, the journal still shows those it holds.
  EMAIL_CHECK_ASKED: 'Vérification d’une adresse e-mail demandée à Hunter.io',
  EMAIL_CHECKS_BATCH: 'Vérification des adresses e-mail existantes demandée : {count} adresses',
  // Platform
  ACCESS_CODE_RENEWED: 'Code d’accès régénéré',
  DEBTOR_CORRECTED: 'Nom ou type d’un débiteur corrigé',
  DEBTOR_DETAILS_CHANGED: 'SIRET, adresse ou interlocuteur d’un débiteur modifiés',
  DEBTOR_ADDRESS_CONFIRMED: 'Adresse d’un débiteur confirmée après un courrier revenu',
  CASE_NOTE_ADDED: 'Note ajoutée à un dossier',
  CASE_NOTES_IMPORTED: 'Notes importées depuis un fichier : {count}',
  // « Commentaires » (17/12/2026): never their text.
  CASE_COMMENT_ADDED: 'Commentaire interne ajouté à un dossier',
  CASE_COMMENT_CHANGED: 'Commentaire interne modifié',
  CASE_COMMENT_DELETED: 'Commentaire interne supprimé',
  CASE_COMMENT_RESTORED: 'Commentaire interne rétabli',
  // « Dossier remis au créancier » (question 485): how many comments, never which nor their text.
  CREDITOR_FILE_ASKED: 'Dossier pour le créancier préparé : {count} commentaires internes inclus',
  INVOICE_STATE_CHANGED: 'Statut d’une facture modifié',
  INSOLVENCY_SUSPENSION_LIFTED: 'Suspension pour procédure collective levée : {count} avis du BODACC',
  INSOLVENCY_SUSPENSION_RESTORED: 'Suspension pour procédure collective rétablie : {count} avis du BODACC',
  BODACC_REFRESH_ASKED: 'Lecture du BODACC demandée pour le débiteur d’un dossier',
  SETTING_CHANGED: 'Paramètres modifiés : {count}',
  FIRM_IDENTITY_CHANGED: 'Identifiants du cabinet modifiés : {count}',
  LETTERS_SET_TO_PRODUCTION: 'Courriers MySendingBox passés en production',
  LETTERS_SET_TO_TEST: 'Courriers MySendingBox repassés en test',
  // The modes of the services, typed in Paramètres techniques since 07/12/2026.
  EMAILS_SET_TO_PRODUCTION: 'E-mails automatiques (Resend) passés en production',
  EMAILS_SET_TO_TEST: 'E-mails automatiques (Resend) repassés en test',
  MAILBOXES_SET_TO_PRODUCTION: 'Boîtes OVH passées en production',
  MAILBOXES_SET_TO_SIMULATED: 'Boîtes OVH repassées en simulé',
  LETTER_SERVER_SET_TO_PRODUCTION: 'Serveur des courriers MySendingBox passé en production',
  LETTER_SERVER_SET_TO_TEST: 'Serveur des courriers MySendingBox repassé en test',
  SMS_SET_TO_PRODUCTION: 'SMS Partner passé en production',
  SMS_SET_TO_SIMULATED: 'SMS Partner repassé en simulé',
  TELEPHONY_SET_TO_PRODUCTION: 'Téléphonie 3CX passée en production',
  TELEPHONY_SET_TO_SIMULATED: 'Téléphonie 3CX repassée en simulé',
  // « Licence 3CX » of Paramètres techniques › Téléphonie (19/12/2026).
  TELEPHONY_LICENCE_SET_TO_API: 'Licence 3CX : 8 postes, avec clé d’API',
  TELEPHONY_LICENCE_SET_TO_NO_API: 'Licence 3CX : 4 postes, sans clé d’API',
  // Removed on 19/12/2026, as above.
  EMAIL_CHECKS_SET_TO_PRODUCTION: 'Vérification des e-mails (Hunter.io) passée en production',
  EMAIL_CHECKS_SET_TO_SIMULATED: 'Vérification des e-mails (Hunter.io) repassée en simulée',
  BANK_FEED_SET_TO_PRODUCTION: 'Lecture de la banque (GoCardless) passée en production',
  BANK_FEED_SET_TO_SIMULATED: 'Lecture de la banque (GoCardless) repassée en simulée',
  BANK_MATCHING_SET_TO_AUTO: 'Pointage des virements passé en automatique',
  BANK_MATCHING_SET_TO_MANUAL: 'Pointage des virements repassé hors automatique',
  MAINTENANCE_STARTED: 'Mode maintenance activé',
  MAINTENANCE_ENDED: 'Mode maintenance désactivé',
  MAINTENANCE_SCHEDULED: 'Maintenance programmée',
  MAINTENANCE_UNSCHEDULED: 'Maintenance programmée annulée',
  AI_SERVER_ENABLED: 'Assistant IA mis en service sur le serveur',
  AI_SERVER_DISABLED: 'Assistant IA coupé sur le serveur',
  SECRET_SAVED: 'Secret enregistré : {secret}',
  SECRET_RENEWED: 'Secret renouvelé : {secret}',
  SECRET_REVOKE_ASKED: 'Révocation demandée : {secret}',
  SECRET_REVOKED: 'Secret révoqué : {secret}',
  SECRET_KEPT: 'Révocation refusée : {secret}',
  SECRET_TESTED: 'Clé testée : {secret}',
  // Service accounts (lot X): the name is read from the account, never written here.
  SERVICE_ACCOUNT_CREATED: 'Compte de service créé : {count} portées',
  SERVICE_ACCOUNT_RENEWED: 'Jeton d’un compte de service renouvelé',
  SERVICE_ACCOUNT_REVOKED: 'Compte de service révoqué',
  // API keys (26/12/2026): the name of a key is read from it, never written here; the case by its link.
  API_KEY_CREATED: 'Clé d’API créée',
  API_KEY_REVOKED: 'Clé d’API révoquée',
  API_KEY_CASE_READ: 'Dossier lu avec une clé d’API',
  // Claude by MCP, from 21 to 23/12/2026: nothing writes these lines any more, the journal still shows those it holds.
  PERSONAL_TOKEN_CREATED: 'Jeton de Claude (MCP) créé',
  PERSONAL_TOKEN_REVOKED: 'Jeton de Claude (MCP) révoqué',
  ASSISTANT_CASE_READ: 'Dossier lu par Claude (MCP)',
  ASSISTANT_CREDITOR_READ: 'Créancier lu par Claude (MCP)',
  // OVH mailboxes (lot R): the address is read from the mailbox, never written here.
  MAILBOX_CREATED: 'Boîte e-mail créée',
  MAILBOX_FOUND: 'Boîte e-mail trouvée chez OVH',
  MAILBOX_REQUEST_REFUSED: 'Demande de boîte e-mail refusée',
  MAILBOX_PASSWORD_CHANGED: 'Mot de passe d’une boîte e-mail changé',
  MAILBOX_REDIRECTION_ADDED: 'Redirection d’une boîte e-mail créée',
  MAILBOX_REDIRECTION_CHANGED: 'Redirection d’une boîte e-mail modifiée',
  MAILBOX_REDIRECTION_REMOVED: 'Redirection d’une boîte e-mail supprimée',
  MAILBOX_AUTO_REPLY_SAVED: 'Réponse automatique d’une boîte e-mail enregistrée',
  MAILBOX_AUTO_REPLY_REMOVED: 'Réponse automatique d’une boîte e-mail supprimée',
  MAILBOX_REMOVAL_ASKED: 'Suppression d’une boîte e-mail demandée',
  MAILBOX_REMOVED: 'Boîte e-mail supprimée chez OVH',
  PLAN_APPROVED: 'Échéancier de {months} mois validé',
  // Litigation (question 163)
  LITIGATION_OPENED: 'Dossier passé en contentieux',
  LITIGATION_CONSENT_NOTED: 'Accord écrit du créancier noté pour le contentieux',
  LITIGATION_STAGE_CHANGED: 'Contentieux : étape {stage} sur 3',
  LITIGATION_CLOSED: 'Procédure contentieuse close',
  // Remittances
  REMITTANCES_VALIDATED: 'Lot de reversements validé : {count} virements',
  REMITTANCE_RETAINED: 'Créancier retenu du lot de reversements',
  REMITTANCES_PAID: 'Reversements marqués comme versés',
  CREDIT_NOTE_ISSUED: 'Avoir émis',
  BILLING_PDF_DOWNLOADED: 'PDF d’un document de la facturation téléchargé',
  STATEMENT_PDF_DOWNLOADED: 'Relevé PDF d’un créancier téléchargé',
  REMITTANCE_STATEMENT_DOWNLOADED: 'Relevé de reversement téléchargé',
  // Signed mandate agreement (question 198)
  CREDITOR_AGREEMENT_UPLOADED: 'Convention de mandat signée déposée',
  CREDITOR_AGREEMENT_DOWNLOADED: 'Convention de mandat signée téléchargée',
  // Signature of the letters (questions 308 and 378)
  FIRM_SIGNER_CHANGED: 'Directeur signataire changé',
  DIRECTOR_SIGNATURE_UPLOADED: 'Image de signature d’un Directeur déposée',
  DIRECTOR_SIGNATURE_WITHDRAWN: 'Image de signature d’un Directeur retirée',
  CREDIT_NOTE_DRAFT_SAVED: 'Brouillon d’avoir enregistré',
  CREDIT_NOTE_DRAFT_DELETED: 'Brouillon d’avoir supprimé',
  // Invoices typed by hand (question 298)
  INVOICE_ISSUED: 'Facture émise',
  INVOICE_SETTLED: 'Facture marquée réglée',
  INVOICE_DRAFT_SAVED: 'Brouillon de facture enregistré',
  INVOICE_DRAFT_DELETED: 'Brouillon de facture supprimé',
  // Comptabilité (17/12/2026): neither a name, nor a reference, nor an amount.
  COMMISSION_SWITCH_SET: 'Date de bascule de la commission fixée au {day}',
  COMMISSION_SWITCH_CLEARED: 'Date de bascule de la commission retirée',
  COMMISSION_INVOICE_ISSUED: 'Facture de commission émise : {count} lignes',
  BANK_CREDIT_MATCHED: 'Crédit du compte dédié associé à un dossier',
  BANK_MATCH_CANCELLED: 'Association d’un crédit du compte dédié annulée',
  BANK_CREDIT_OUT_OF_SCOPE: 'Opération du compte dédié marquée hors recouvrement',
  BANK_CREDIT_RESTORED: 'Opération du compte dédié remise à associer',
  BANK_STATEMENT_IMPORTED: 'Relevé du compte dédié importé : {count} opérations nouvelles',
  BANK_CONNECTION_ASKED: 'Connexion du compte dédié demandée à la banque',
  BANK_CONNECTION_ENDED: 'Compte dédié déconnecté',
  // Pointage sur les factures (18/12/2026).
  BANK_PROPOSAL_REJECTED: 'Proposition de pointage d’un crédit rejetée',
  BANK_RECONCILIATION_EXPORTED: 'Rapprochement bancaire exporté : {count} opérations',
  // Quotes and contracts, the answer of the client noted by hand (question 299)
  COMMERCIAL_DRAFT_SAVED: 'Brouillon de devis ou de contrat enregistré',
  COMMERCIAL_DRAFT_DELETED: 'Brouillon de devis ou de contrat supprimé',
  QUOTE_ISSUED: 'Devis émis',
  QUOTE_DECIDED: 'Réponse au devis notée',
  CONTRACT_ISSUED: 'Contrat émis',
  CONTRACT_SIGNED: 'Contrat marqué signé',
  // Registry of the RGPD
  GDPR_REQUEST_ADDED: 'Demande RGPD enregistrée',
  GDPR_REQUEST_ANSWERED: 'Demande RGPD traitée',
  GDPR_REQUEST_REFUSED: 'Demande RGPD refusée',
  GDPR_REQUEST_OPEN: 'Demande RGPD rouverte',
  GDPR_EXPORTED: 'Export RGPD des données d’un débiteur',
  // Exports of the lists (CSV): what the list shows to whoever asks, nothing more
  DASHBOARD_EXPORTED: 'Export CSV du tableau de bord',
  CASES_EXPORTED: 'Export CSV des débiteurs : {count} dossiers',
  CASE_EXCHANGES_EXPORTED: 'Export CSV des échanges des débiteurs : {count} échanges',
  REPORTS_EXPORTED: 'Export CSV des rapports',
  // « Exporter l'agenda » (13/12/2026): the reminders of one's own cases, for a calendar
  AGENDA_EXPORTED: 'Export de l’agenda des relances : {count} relances',
  REPORT_PDF_DOWNLOADED: 'PDF des rapports téléchargé',
  SCHEDULED_REPORT_ADDED: 'Rapport programmé créé : {count} destinataires',
  SCHEDULED_REPORT_CHANGED: 'Rapport programmé modifié : {count} destinataires',
  SCHEDULED_REPORT_SWITCHED: 'Rapport programmé activé ou suspendu',
  // Templates of the reports (17/12/2026): never their name
  REPORT_TEMPLATE_ADDED: 'Modèle de rapport créé',
  REPORT_TEMPLATE_CHANGED: 'Modèle de rapport modifié',
  REPORT_TEMPLATE_REMOVED: 'Modèle de rapport supprimé',
  // Campaigns of calls (question 242)
  CALL_CAMPAIGN_ADDED: 'Campagne d’appels créée',
  CALL_CAMPAIGN_ARCHIVED: 'Campagne d’appels archivée',
  CALL_CAMPAIGN_RESTORED: 'Campagne d’appels rétablie',
  // Reports written to a creditor (question 313)
  CREDITOR_REPORT_SENT: 'Rapport rédigé envoyé au créancier',
  // Enrichissement (19/12/2026): never the name of the file nor what it holds
  ENRICHMENT_SENT: 'Fichier envoyé à l’enrichissement : {count} lignes',
  ENRICHMENT_DOWNLOADED: 'Fichier enrichi téléchargé',
  TEAM_EXPORTED: 'Export CSV de l’équipe : {count} collaborateurs',
  PLANS_EXPORTED: 'Export des échéanciers : {count} plans',
  AI_JOURNAL_EXPORTED: 'Export CSV du journal de l’IA : {count} lignes',
  GDPR_ERASED: 'Données d’un débiteur anonymisées à sa demande : {count} dossiers',
} as const;
export type AuditAction = keyof typeof AUDIT_ACTIONS;

const WORDS: Record<string, string> = { ...ROLE_LABELS, ...DELEGATION_LABELS } satisfies Record<Role, string> & Record<string, string>;

/** A day kept as `2026-07-01` (rates, imports of letters), written as the firm writes it. */
const DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;
/** The name of a key, as Paramètres techniques › Secrets calls it (13/12/2026: « RESEND_API_KEY » became « Resend »). */
const SECRET_NAMES: Record<string, string> = { ...SERVICE_SECRETS, ...INTERNAL_SECRETS };

export function auditSentence(action: string, params: Record<string, unknown>): string {
  const sentence: string = AUDIT_ACTIONS[action as AuditAction] ?? action;
  return sentence.replace(/\{(\w+)\}/gu, (_whole, name: string) => {
    const value = String(params[name] ?? '');
    if (Object.hasOwn(WORDS, value)) return WORDS[value]!;
    if (name === 'secret' && Object.hasOwn(SECRET_NAMES, value)) return SECRET_NAMES[value]!;
    const day = DAY.exec(value);
    return day ? `${day[3]}/${day[2]}/${day[1]}` : value;
  });
}
