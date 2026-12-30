import { z } from 'zod';
import { cents } from './money';
import { ID_MAX } from './limits';

export const documentCategory = z.enum(['REMINDER_LETTER', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'INVOICE', 'EVIDENCE', 'COURT', 'REMITTANCE', 'RECEIPT']);
export type DocumentCategory = z.infer<typeof documentCategory>;
export const DOCUMENT_CATEGORIES: Record<DocumentCategory, string> = {
  REMINDER_LETTER: 'Courriers de relance',
  FORMAL_NOTICE: 'Mises en demeure',
  PAYMENT_PLAN: 'Échéanciers signés',
  INVOICE: 'Factures du créancier',
  EVIDENCE: 'Justificatifs et preuves',
  COURT: 'Actes judiciaires',
  REMITTANCE: 'Relevés de reversement',
  RECEIPT: 'Quittances',
};
/** Where a document stands, as « Statut » filters the list (06/12/2026); its label is `status` of the item. */
export const documentState = z.enum(['TO_FILE', 'SCANNING', 'BLOCKED', 'SHARED', 'RECEIVED']);
export type DocumentState = z.infer<typeof documentState>;
export const DOCUMENT_STATES: Record<DocumentState, string> = {
  TO_FILE: 'À classer',
  SCANNING: 'Analyse en cours',
  BLOCKED: 'Bloqué par l’antivirus',
  SHARED: 'Partagé au créancier',
  RECEIVED: 'Reçu',
};
export const documentItem = z.object({
  id: z.string(),
  category: documentCategory,
  name: z.string(),
  title: z.string(),
  debtor: z.string(),
  caseId: z.string().nullable(),
  creditor: z.string(),
  creditorId: z.string(),
  date: z.iso.date(),
  size: z.string(),
  kind: z.enum(['PDF', 'DOCX', 'PNG', 'JPEG']),
  state: documentState,
  status: z.string(),
  tone: z.enum(['info', 'success', 'neutral', 'marine', 'warning']),
  /** The last sending of the document (« Lettre recommandée · envoyée le 18/11/2026 »); « — » without any. */
  tracking: z.string(),
  author: z.string(),
  /** The original that left with the access code is kept encrypted (question 118): said to the Director alone. */
  sealedOriginal: z.boolean().optional(),
  /**
   * Opening its file is noted in the audit, as a download (06/12/2026): a case this person does not act on (the Director
   * on another's), or none (to be filed). Its preview then waits for « Afficher l’aperçu ».
   */
  auditedReading: z.boolean(),
  /** This person acts on its case: it may be shared or posted. False for one to file, or of a case only read (the Director). */
  canAct: z.boolean(),
  /** Neither shared nor posted: it carries the access code of the debtor, as the API would answer. */
  containsAccessCode: z.boolean(),
  /** Since when the creditor sees it; null: not shared. */
  sharedOn: z.iso.date().nullable(),
  /** The debtor sees it in their own space. */
  visibleToDebtor: z.boolean(),
  /** When the antivirus answered; null while it has not. */
  scannedOn: z.iso.date().nullable(),
  /**
   * « Mettre à la corbeille » (17/12/2026): ALLOWED, or why it stays; null when this person never trashes (a claims
   * officer, the Director on a case of another).
   */
  trash: z.union([z.literal('ALLOWED'), z.enum(['NOT_SCANNED', 'COMMUNICATED', 'KEPT_AS_PROOF'])]).nullable(),
  /**
   * « Dossier remis au créancier » (question 485): how many internal comments it carries, said before it is shared; it never
   * goes to the debtor. Absent from any other document.
   */
  creditorFile: z.object({ comments: z.number().int().min(0) }).optional(),
});
export type DocumentItem = z.infer<typeof documentItem>;
export const documentSort = z.enum(['date', 'name']);
export type DocumentSort = z.infer<typeof documentSort>;
export const DOCUMENT_SORTS: Record<DocumentSort, string> = { date: 'Plus récents', name: 'Nom (A à Z)' };
/**
 * The filters of « Tous les documents », in the URL (06/12/2026): the search itself, which may name a debtor or an
 * invoice, goes in the body (`searchBody`), never in the URL.
 */
export const documentSearchQuery = z.object({
  category: z.union([documentCategory, z.literal('all')]).default('all'),
  creditor: z.string().max(ID_MAX).default('all'),
  state: z.union([documentState, z.literal('all')]).default('all'),
  /** « Documents » of a case (11/12/2026): its documents only. */
  case: z.string().max(ID_MAX).default('all'),
  sort: documentSort.default('date'),
  page: z
    .string()
    .regex(/^\d{1,5}$/u)
    .transform(Number)
    .refine((page) => page >= 1)
    .default(1),
  /** Lines per page, as the other lists offer them. */
  size: z.enum(['25', '50', '100']).transform(Number).default(25),
});
export type DocumentSearch = z.infer<typeof documentSearchQuery>;
/** One page of « Tous les documents », found by the API among all the documents the person may read. */
export const documentList = z.object({
  items: z.array(documentItem),
  /** Documents matching the filters and the search, every page. */
  found: z.number().int().nonnegative(),
  /** The page given: the last one when the one asked is beyond. */
  page: z.number().int().positive(),
  /** Every document the person may read, and their size: the line under the title. */
  total: z.number().int().nonnegative(),
  size: z.string(),
  /** By category, with the other filters and the search: the counts of « Catégories de documents ». */
  counts: z.record(documentCategory, z.number().int().nonnegative()),
});
export type DocumentList = z.infer<typeof documentList>;

/** « Historique » of a document: what the team may read of its life, oldest first (the audit only for whoever reads it). */
export const documentHistory = z.object({
  items: z.array(
    z.object({
      at: z.iso.datetime({ offset: true }),
      title: z.string(),
      who: z.string().nullable(),
      tone: z.enum(['info', 'success', 'warning', 'danger', 'neutral']),
      /** Why a sending failed, in the words of the firm (question 210); absent otherwise. */
      detail: z.string().max(200).optional(),
    }),
  ),
});
export type DocumentHistory = z.infer<typeof documentHistory>;

export const letterTemplate = z.enum(['FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'CLEARANCE']);
export type LetterTemplate = z.infer<typeof letterTemplate>;
/** How a letter leaves, with the label of the screen « Rédaction ». */
export const composeChannel = z.enum(['EMAIL_PDF', 'EMAIL_SIGNATURE', 'REGISTERED_LETTER', 'LETTER', 'DOWNLOAD']);
export type ComposeChannel = z.infer<typeof composeChannel>;
/**
 * What « Rédaction » offers (24/12/2026): the proposal of a plan is no longer written there. Its debtor is told of
 * it from the plan itself (« Prévenir le débiteur »), by the e-mail that opens the debtor space.
 */
export const composedTemplate = letterTemplate.exclude(['PAYMENT_PLAN']);
export type ComposedTemplate = z.infer<typeof composedTemplate>;
export const composedChannel = composeChannel.exclude(['EMAIL_SIGNATURE']);
export type ComposedChannel = z.infer<typeof composedChannel>;
export const COMPOSE_CHANNELS: Record<ComposeChannel, string> = {
  EMAIL_PDF: 'E-mail avec PDF joint',
  // The debtor space, where the proposal of a plan is signed by a one-time code (« Signer l’échéancier », question 449).
  EMAIL_SIGNATURE: 'E-mail avec lien vers l’espace paiement',
  REGISTERED_LETTER: 'Lettre recommandée avec AR (MySendingBox)',
  LETTER: 'Courrier simple (MySendingBox)',
  DOWNLOAD: 'Télécharger seulement',
};
/** Days between two levels of reminder sent from the list (question 220). */
export const REMINDER_GAP_DAYS = 7;
/** An e-mail whose fate is unknown holds its case that long; after that it counts as one that has left (question 220). */
export const UNCERTAIN_BLOCK_HOURS = 48;
/**
 * An e-mail still uncertain that long after it was asked, with no event of Resend and nobody having decided, is noted as
 * sent on the day it was asked: the cautious reading the cap and the levels already make of it.
 */
export const UNCERTAIN_SETTLE_DAYS = 14;
/** Cases in one grouped reminder: a page of the list at most. */
export const REMINDER_BATCH_MAX = 100;
/** Why nothing left for a case; the same codes when the API refuses a single sending (409). */
export const sendingRefusal = z.enum([
  'NO_FIRST_LETTER',
  'CONTACT_CAP',
  'OUTSIDE_HOURS',
  'NO_EMAIL',
  'NO_ADDRESS',
  'INDIVIDUAL',
  'NOT_SETTLED',
  'CASE_CLOSED',
  'FIRM_INCOMPLETE',
  'NOT_AVAILABLE',
  'UNKNOWN_RECIPIENT',
  'CASE_DISPUTED',
  'CASE_ON_HOLD',
  'DEBTOR_INSOLVENT',
  'PLAN_RESPECTED',
  'PROMISE_PENDING',
  'SERVICE_NOT_READY',
  'NO_NEXT_REMINDER',
  'REMINDER_PENDING',
  'TOO_SOON',
  'LEVEL_CHANGED',
  'NO_NEXT_INSTALLMENT',
  'INSTALLMENT_CHANGED',
  'NO_PLAN_PROPOSED',
  'ADDRESS_TO_CHECK',
  'NOTHING_DUE',
]);
export type SendingRefusal = z.infer<typeof sendingRefusal>;
export const SENDING_REFUSALS: Record<SendingRefusal, string> = {
  NO_FIRST_LETTER: 'aucun premier courrier postal n’a encore été envoyé pour ce dossier',
  CONTACT_CAP: 'le plafond de contacts de ce débiteur est atteint',
  OUTSIDE_HOURS: 'l’envoi est hors des plages autorisées',
  NO_EMAIL: 'le dossier n’a aucune adresse e-mail utilisable',
  NO_ADDRESS: 'l’adresse postale du débiteur est incomplète, ou trop longue pour la fenêtre de l’enveloppe',
  INDIVIDUAL: 'les relances par e-mail ne s’adressent pas à un particulier',
  NOT_SETTLED: 'le dossier n’est pas soldé',
  NO_PLAN_PROPOSED: 'aucun échéancier n’attend l’accord du débiteur',
  CASE_CLOSED: 'le dossier est clos',
  FIRM_INCOMPLETE: 'des valeurs du cabinet sont encore entre crochets dans Paramètres',
  NOT_AVAILABLE: 'ce mode d’envoi n’est pas encore disponible',
  UNKNOWN_RECIPIENT: 'le destinataire n’est pas une adresse e-mail du dossier',
  CASE_DISPUTED: 'la créance est contestée ou au contentieux',
  CASE_ON_HOLD: 'le dossier est suspendu à la demande du créancier',
  // A collective procedure of the debtor published at the BODACC, not lifted for the case (watch of the BODACC, 07/12/2026).
  DEBTOR_INSOLVENT: 'le débiteur fait l’objet d’une procédure collective',
  PLAN_RESPECTED: 'l’échéancier du dossier est respecté',
  // A promise of payment noted on a call sheet, until its day (question 218): a text to validate.
  PROMISE_PENDING: 'une promesse de paiement suspend les relances jusqu’à la date promise incluse',
  SERVICE_NOT_READY: 'le service d’envoi n’est pas encore configuré',
  // A grouped reminder never sends the formal notice, nor anything after one (question 220).
  NO_NEXT_REMINDER: 'la relance suivante est une mise en demeure, ou elle est déjà partie : la suite se décide sur la fiche du dossier',
  REMINDER_PENDING: 'une relance de ce dossier est encore en cours d’envoi par le même canal',
  TOO_SOON: `la relance précédente est partie depuis moins de ${REMINDER_GAP_DAYS} jours`,
  LEVEL_CHANGED: 'la relance à envoyer n’est plus celle qui a été confirmée',
  // Reminder of an installment (question 221).
  NO_NEXT_INSTALLMENT: 'l’échéancier n’est pas en cours ou n’a plus d’échéance à venir',
  INSTALLMENT_CHANGED: 'la prochaine échéance n’est plus celle qui a été confirmée',
  // A letter came back for want of a right address (lot 7): no letter leaves until the address is confirmed or changed.
  ADDRESS_TO_CHECK: 'adresse à vérifier : le dernier courrier est revenu',
  // A reminder by SMS names what is owed (07/12/2026): nothing left to pay, nothing to remind.
  NOTHING_DUE: 'plus rien n’est dû sur ce dossier',
};
/**
 * Why « Envoyer » of Documents refused a document (409), or why its letter failed afterwards (question 210): the rules of
 * a plain letter, then those of the document itself.
 */
export const documentSendingRefusal = z.enum([
  ...sendingRefusal.options,
  'TO_FILE',
  'NOT_SCANNED',
  'CONTAINS_ACCESS_CODE',
  'NOT_PDF',
  'FILE_TOO_LARGE',
  'UNKNOWN_DOCUMENT',
  'CREDITOR_FILE',
]);
export type DocumentSendingRefusal = z.infer<typeof documentSendingRefusal>;
export const DOCUMENT_SENDING_REFUSALS: Record<DocumentSendingRefusal, string> = {
  ...SENDING_REFUSALS,
  TO_FILE: 'le document n’est rattaché à aucun dossier : classez-le d’abord',
  NOT_SCANNED: 'l’analyse antivirus du document n’est pas terminée',
  CONTAINS_ACCESS_CODE: 'le document contient le code d’accès du débiteur',
  NOT_PDF: 'seul un PDF part par courrier',
  FILE_TOO_LARGE: 'le document dépasse 10 Mo',
  UNKNOWN_DOCUMENT: 'le document n’est plus dans le dossier',
  CREDITOR_FILE: 'ce dossier est préparé pour le créancier : il ne part jamais au débiteur',
};
/** Reminder of the next installment of a plan (question 221): the installment shown in the confirmation. */
export const installmentReminderBody = z.object({
  number: z.number().int().min(1).max(60),
  amount: z.number().int().min(1).max(2_000_000_000),
});
/** The code of a channel from the label shown in the list « Envoi ». */
export const composeChannelOf = (label: string): ComposeChannel =>
  (Object.keys(COMPOSE_CHANNELS) as ComposeChannel[]).find((code) => COMPOSE_CHANNELS[code] === label) ?? 'DOWNLOAD';
/**
 * Whether a letter of Rédaction waits for the first letter of its case (question 83), which only a registered
 * letter becomes: the firm reminder and the formal notice quote it, whatever the channel; nothing leaves by e-mail before
 * it; a plain letter never is one, so its reminder waits too. The certificate never waits; the PDF alone of a friendly
 * reminder or of a plan is sent to nobody.
 */
export function needsFirstLetter(template: LetterTemplate, channel: ComposeChannel): boolean {
  if (template === 'FIRM' || template === 'FORMAL_NOTICE') return true;
  if (template === 'FRIENDLY') return channel === 'EMAIL_PDF' || channel === 'LETTER';
  return template === 'PAYMENT_PLAN' && channel === 'EMAIL_SIGNATURE';
}
/** What a grouped sending did: how many left for the queue, and which cases were left out, with the reason. */
export const sendingOutcome = z.object({
  queued: z.number().int().nonnegative(),
  skipped: z.array(z.object({ id: z.string(), reason: sendingRefusal })),
});
export type SendingOutcome = z.infer<typeof sendingOutcome>;
/** What a grouped reminder sends: the two first levels, never the formal notice. */
export const batchTemplate = z.enum(['FRIENDLY', 'FIRM']);
export type BatchTemplate = z.infer<typeof batchTemplate>;
export const BATCH_TEMPLATE_LABELS: Record<BatchTemplate, [one: string, many: string]> = {
  FRIENDLY: ['rappel amiable', 'rappels amiables'],
  FIRM: ['relance ferme', 'relances fermes'],
};
/** Before the confirmation: the reminder each case would receive now, or why it would receive none. */
/**
 * E-mails and registered letters « incertains » for 48 hours at least, that no answer of Resend or MySendingBox has settled:
 * a person decides (Collection manager, or the Director on their cases). Neither address nor text: the case, the debtor,
 * the step and the day it was asked. A letter noted « Partie » never becomes the first letter of the case.
 */
export const uncertainSendings = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      caseId: z.string(),
      reference: z.string(),
      siret: z.string().nullable().optional(),
      debtor: z.string(),
      channel: z.enum(['EMAIL', 'REGISTERED_LETTER']),
      /** Level of an e-mail; null for the reminder of an installment (question 221), and for a letter. */
      level: z.number().int().min(1).max(3).nullable(),
      /** The letter, for a registered letter; null for an e-mail. */
      letter: z.enum(['FRIENDLY', 'FIRM', 'FORMAL_NOTICE']).nullable(),
      askedAt: z.iso.datetime({ offset: true }),
    }),
  ),
});
export type UncertainSendings = z.infer<typeof uncertainSendings>;
/** « Partie » or « Non partie ». */
export const sendingSettlementBody = z.object({ outcome: z.enum(['SENT', 'NOT_SENT']) });
export const reminderPreview = z.object({
  items: z.array(z.object({ id: z.string(), template: batchTemplate.nullable(), reason: sendingRefusal.nullable() })),
});
export type ReminderPreview = z.infer<typeof reminderPreview>;
/** « 2 non envoyés : le plafond de contacts de ce débiteur est atteint (2) » ; empty when everything left. */
export function skippedText(outcome: SendingOutcome): string {
  if (outcome.skipped.length === 0) return '';
  const counts = new Map<SendingRefusal, number>();
  for (const item of outcome.skipped) counts.set(item.reason, (counts.get(item.reason) ?? 0) + 1);
  const reasons = [...counts].map(([reason, count]) => `${SENDING_REFUSALS[reason]} (${count})`).join(' ; ');
  return `${outcome.skipped.length} non envoyé${outcome.skipped.length > 1 ? 's' : ''} : ${reasons}`;
}
export const LETTER_TEMPLATES: Record<LetterTemplate, { label: string; hint: string; subject: string; channel: string; slug: string }> = {
  FRIENDLY: {
    label: 'Relance amiable',
    hint: 'Premier rappel courtois',
    subject: 'Rappel – factures impayées',
    channel: COMPOSE_CHANNELS.EMAIL_PDF,
    slug: 'amiable',
  },
  FIRM: {
    label: 'Relance ferme',
    hint: 'Avec indemnités de retard',
    subject: 'Relance – factures impayées',
    channel: COMPOSE_CHANNELS.EMAIL_PDF,
    slug: 'ferme',
  },
  FORMAL_NOTICE: {
    label: 'Mise en demeure',
    hint: 'Dernier avertissement avant procédure',
    subject: 'Mise en demeure de payer',
    channel: COMPOSE_CHANNELS.REGISTERED_LETTER,
    slug: 'demeure',
  },
  PAYMENT_PLAN: {
    label: 'Proposition d’échéancier',
    hint: 'Plan de paiement à signer',
    subject: 'Proposition d’échéancier',
    channel: COMPOSE_CHANNELS.EMAIL_SIGNATURE,
    slug: 'echeancier',
  },
  CLEARANCE: {
    label: 'Attestation de solde',
    hint: 'Confirme le paiement intégral',
    subject: 'Attestation de solde',
    channel: COMPOSE_CHANNELS.EMAIL_PDF,
    slug: 'attestation',
  },
};
export const letterRecipient = z.object({
  caseId: z.string(),
  name: z.string(),
  contact: z.string(),
  address: z.array(z.string()),
  creditor: z.string(),
  reference: z.string(),
  isIndividual: z.boolean(),
  /** A clearance certificate only leaves for a settled case. */
  settled: z.boolean(),
  /** The last reminder that left, whatever its channel; null when none did. */
  lastReminder: z.iso.date().nullable(),
  /**
   * The last sending of the case by e-mail or by post, one still on its way included (29/12/2026). `freeOn`: the day
   * Rédaction may send a reminder again (`REMINDER_GAP_DAYS`); null when it may today.
   */
  lastSending: z.object({ channel: z.enum(['EMAIL', 'LETTER', 'REGISTERED_LETTER']), on: z.iso.date(), freeOn: z.iso.date().nullable() }).nullable(),
  firstLetter: z.object({ reference: z.string(), date: z.iso.date() }).nullable(),
  interest: cents,
  invoices: z.array(z.object({ number: z.string(), due: z.iso.date(), amount: cents })),
  /**
   * The SIRET of a company or a sole trader, for the line « Répertoire Sirene » of the confirmation of a registered letter
   * (question 342); null for an individual, a debtor without SIRET, or one forgotten.
   */
  register: z.object({ kind: z.enum(['COMPANY', 'SOLE_TRADER']), siret: z.string().regex(/^\d{14}$/u) }).nullable(),
});
export type LetterRecipient = z.infer<typeof letterRecipient>;
/** The API reads the file, then attaches it to a case its author may act on, or leaves it to be filed. */
export const importedDocument = z.object({ id: z.string(), status: z.enum(['ATTACHED', 'TO_FILE']) });
/**
 * « Documents » of a case (13/12/2026): a file dropped there goes to that case only, never to another one its text names;
 * an open case one acts on, which the API checks again. Without it, the case is found by the numbers of its invoices.
 */
export const documentImportQuery = z.object({ caseId: z.string().min(1).max(ID_MAX).optional() });
export type DocumentImportQuery = z.infer<typeof documentImportQuery>;
/**
 * A case where a document to file may go (« Rattacher à un dossier », 06/12/2026): open, and one acts on it. What tells it
 * apart from the cases of the same name comes with it.
 */
export const documentCase = z.object({
  id: z.string(),
  debtor: z.string(),
  /** « SIRET 512 384 920 00027 », or « Particulier ». */
  identifier: z.string(),
  creditor: z.string(),
  reference: z.string(),
});
export type DocumentCase = z.infer<typeof documentCase>;
export const documentCases = z.object({ items: z.array(documentCase) });
export type DocumentCases = z.infer<typeof documentCases>;
export const composeData = z.object({
  firm: z.object({ name: z.string(), address: z.string(), phone: z.string(), siren: z.string() }),
  recipients: z.array(letterRecipient),
  /**
   * What MySendingBox asks for the shortest letter, in cents, and the day it said so (29/12/2026); null while it has not
   * answered. A longer letter costs more.
   */
  postage: z.object({
    LETTER: z.object({ price: cents, on: z.iso.date() }).nullable(),
    REGISTERED_LETTER: z.object({ price: cents, on: z.iso.date() }).nullable(),
  }),
  /** `withoutFirstLetter`: debtors left out of any reminder that must recall a first letter. */
  batch: z
    .object({
      creditors: z.array(z.object({ id: z.string(), name: z.string() })),
      debtors: z.number().int(),
      invoices: z.number().int(),
      amount: cents,
      withoutFirstLetter: z.number().int(),
    })
    .nullable(),
});
export type ComposeData = z.infer<typeof composeData>;
/** The debtors a letter may go to, beyond the most recent of `composeData` (26/12/2026): by their words, or the case one comes from. */
export const letterRecipients = z.object({ items: z.array(letterRecipient) });
export type LetterRecipients = z.infer<typeof letterRecipients>;
/**
 * The very letter that would leave for a case (26/12/2026): the published template, written by what writes the PDF. Without
 * the access code, which the copy of the case never carries either. `refusal`: the rule that keeps it from being written.
 */
export const letterPreview = z.object({
  html: z.string().nullable(),
  refusal: sendingRefusal.or(z.literal('UNREADABLE_MESSAGE')).nullable(),
  /** What the letter asks for, in cents: its total. */
  amount: cents.nullable(),
});
export type LetterPreview = z.infer<typeof letterPreview>;
/** The e-mail each reminder leaves with, by its level: what it claims depends on it (`reminderAmount`). */
export const REMINDER_LEVELS = { FRIENDLY: 1, FIRM: 2, FORMAL_NOTICE: 3 } as const;
export type ReminderTemplate = keyof typeof REMINDER_LEVELS;
/** The three e-mails of the reminders, named after what the debtor reads (30/12/2026); a letter keeps the name of its template. */
export const REMINDER_EMAIL_LABELS: Record<ReminderTemplate, string> = {
  FRIENDLY: 'Niveau 1 : relance de paiement',
  FIRM: 'Niveau 2 : deuxième rappel',
  FORMAL_NOTICE: 'Niveau 3 : dernier avis avant procédure',
};
/**
 * `POST /documents/compose/email`: the e-mail of a reminder as it would leave for this case (30/12/2026), the access code
 * masked. `refusal`: the rule that keeps it from being written; nothing else is then given.
 */
export const reminderEmail = z.object({
  subject: z.string().nullable(),
  html: z.string().nullable(),
  /** The same message without its layout, for the application of the phone. */
  text: z.string().nullable(),
  refusal: sendingRefusal.or(z.literal('UNREADABLE_MESSAGE')).nullable(),
});
export type ReminderEmail = z.infer<typeof reminderEmail>;
/** The selection of a grouped sending (Rédaction): a creditor or all, and how late the oldest invoice is. */
export const COMPOSE_AGES = ['0-30', '31-60', '60+'] as const;
export const composeQuery = z.object({
  creditor: z
    .union([z.literal('all'), z.uuid()])
    .catch('all')
    .default('all'),
  age: z.enum(COMPOSE_AGES).catch('31-60').default('31-60'),
});

/** The 40 € fixed indemnity only concerns professional debtors, never an individual. */
export const fixedIndemnity = (recipient: Pick<LetterRecipient, 'isIndividual' | 'invoices'>) =>
  recipient.isIndividual ? 0 : recipient.invoices.length * 4000;
export function letterTotals(recipient: LetterRecipient, withIndemnity: boolean) {
  const principal = recipient.invoices.reduce((sum, item) => sum + item.amount, 0);
  const indemnity = withIndemnity ? fixedIndemnity(recipient) : 0;
  return { principal, interest: recipient.interest, indemnity, total: principal + recipient.interest + indemnity };
}
/** The amount claimed by a letter: interest only appears in a formal notice. */
export function letterAmount(template: LetterTemplate, recipient: LetterRecipient, withIndemnity: boolean) {
  const { principal, indemnity, total } = letterTotals(recipient, withIndemnity && (template === 'FIRM' || template === 'FORMAL_NOTICE'));
  return template === 'FORMAL_NOTICE' ? total : principal + indemnity;
}
/**
 * The amount an e-mail reminder announces (question 213), as the letters of the same name: the principal left, the
 * indemnities from the firm reminder on (level 2), interest in the formal notice only (level 3).
 */
export const reminderAmount = (level: number, owed: { principal: number; fees: number; interest: number }) =>
  owed.principal + (level >= 2 ? owed.fees : 0) + (level >= 3 ? owed.interest : 0);
/** « Prévenir le débiteur » of a plan that waits for its signature: the body `POST /documents/compose` expects. */
export const planNotice = (caseId: string) => ({
  template: 'PAYMENT_PLAN' as const,
  caseIds: [caseId],
  filters: null,
  expected: 1,
  channel: 'EMAIL_SIGNATURE' as const,
  delay: 8,
  options: { table: false, pay: false, indemnity: false },
});

/**
 * What became of the e-mail that tells the debtor of the plan just proposed (26/12/2026): `SENT`, or the rule that held it
 * back (the plan is proposed all the same). Null while the plan still waits for the Responsable or the creditor.
 */
export const planProposed = z.object({ notice: z.union([z.literal('SENT'), sendingRefusal]).nullable() });
export type PlanProposed = z.infer<typeof planProposed>;

/** « Corbeille » of Documents (17/12/2026): a document stays there 30 days, then is erased for good. */
export const DOCUMENT_TRASH_DAYS = 30;
export const documentTrashRefusal = z.enum(['NOT_SCANNED', 'COMMUNICATED', 'KEPT_AS_PROOF']);
export type DocumentTrashRefusal = z.infer<typeof documentTrashRefusal>;
/** Why a document cannot go to the trash, as the button says it. */
export const DOCUMENT_TRASH_REFUSALS: Record<DocumentTrashRefusal, string> = {
  NOT_SCANNED: 'l’analyse antivirus du document n’est pas terminée',
  COMMUNICATED: 'le document a été communiqué au créancier ou au débiteur',
  KEPT_AS_PROOF: 'le document sert de preuve (envoi, quittance, échéancier, message ou comptabilité) : il est conservé',
};
export const trashedDocument = z.object({
  id: z.string(),
  category: documentCategory,
  name: z.string(),
  title: z.string(),
  kind: z.enum(['PDF', 'DOCX', 'PNG', 'JPEG']),
  size: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  caseId: z.string().nullable(),
  /** Put in the trash on that day, by that colleague. */
  trashedOn: z.iso.date(),
  trashedBy: z.string(),
  /** Erased for good on that day, at night. */
  erasedOn: z.iso.date(),
});
export type TrashedDocument = z.infer<typeof trashedDocument>;
export const documentTrash = z.object({ items: z.array(trashedDocument) });
export type DocumentTrash = z.infer<typeof documentTrash>;
