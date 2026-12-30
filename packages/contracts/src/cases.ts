import { z } from 'zod';
import { checkCoordinate, coordinateKind, coordinateSource } from './communication';
import { creditorRequestItem } from './creditorRequests';
import { invoiceState, scenarioCode } from './creditors';
import { caseStatus } from './dashboard';
import { isValidSiret, sirenOf } from './debtorAccess';
import { isValidSiren } from './firm';
import { formatDate } from './format';
import { companyRecord } from './companies';
import { bodaccFilter, bodaccLevel, debtorBodacc } from './bodacc';
import { caseInsolvency } from './insolvency';
import { atMost, ID_MAX } from './limits';
import { cents, enteredAmount } from './money';

/** What an open case still lacks to be followed up (23/12/2026): never the SIRET of an individual. */
export const caseGap = z.enum(['SIRET', 'ADDRESS', 'EMAIL', 'PHONE']);
export type CaseGap = z.infer<typeof caseGap>;
export const CASE_GAP_LABELS: Record<CaseGap, string> = { SIRET: 'SIRET', ADDRESS: 'adresse', EMAIL: 'e-mail', PHONE: 'téléphone' };
export const caseListItem = z.object({
  id: z.string(),
  reference: z.string(),
  name: z.string(),
  identifier: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  invoicesLabel: z.string(),
  amount: cents,
  daysLate: z.number().int().nullable(),
  status: caseStatus,
  statusLabel: z.string(),
  nextAction: z.string(),
  nextDate: z.string(),
  officerId: z.string().nullable(),
  officer: z.string().nullable(),
  canAct: z.boolean(),
  /** The score of the debtor drawn from the BODACC (17/12/2026), once read; null for an individual, a sole trader, or before. */
  bodaccScore: z.number().int().min(0).max(100).nullable(),
  bodaccLevel: bodaccLevel.nullable(),
  /** The company debtor has ceased, says the register of companies at its last reading (19/12/2026). */
  companyCeased: z.boolean(),
  /** Empty for a closed case. */
  missing: z.array(caseGap),
});
export type CaseListItem = z.infer<typeof caseListItem>;
export const caseFilter = z.enum(['all', 'overdue', 'reminder', 'promise', 'dispute', 'settled', 'unassigned']);
export type CaseFilter = z.infer<typeof caseFilter>;
export const caseList = z.object({
  items: z.array(caseListItem),
  total: z.number().int(),
  counts: z.record(caseFilter, z.number().int()),
  stats: z.object({
    outstanding: cents,
    invoices: z.number().int(),
    overdue: z.number().int(),
    overdueAmount: cents,
    promises: z.number().int(),
    promisesToday: z.number().int(),
    recovered: cents,
    /** Null without any goal in the settings: no ratio is shown (question 97). */
    targetRatio: z.number().nullable(),
  }),
});

/** How a debtor paid (30/12/2026). The firm still asks for a cheque or a transfer: plans, promises and its invoices know these two alone. */
export const paymentMethod = z.enum(['CHEQUE', 'TRANSFER', 'CARD', 'DIRECT_DEBIT', 'CASH', 'UNSPECIFIED']);
export type PaymentMethod = z.infer<typeof paymentMethod>;
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CHEQUE: 'Chèque',
  TRANSFER: 'Virement',
  CARD: 'Carte bancaire',
  DIRECT_DEBIT: 'Prélèvement',
  CASH: 'Espèces',
  UNSPECIFIED: 'Non spécifié',
};
/** The means of a plan: a cheque or a transfer, as PostgreSQL holds it (`payment_plans_method`). */
export const planMethod = (method: PaymentMethod): 'CHEQUE' | 'TRANSFER' => (method === 'CHEQUE' ? 'CHEQUE' : 'TRANSFER');
/** Who collected it: what the creditor collected lowers the debt, bears the commission, and is never transferred to it again. */
export const paymentCollector = z.enum(['FIRM', 'CREDITOR']);
export type PaymentCollector = z.infer<typeof paymentCollector>;
export const PAYMENT_COLLECTOR_LABELS: Record<PaymentCollector, string> = { FIRM: 'Legarec', CREDITOR: 'Créancier directement' };
export const paymentStatus = z.enum(['RECEIVED', 'DEPOSITED', 'CASHED', 'BOUNCED', 'RECONCILED', 'TO_RECONCILE']);
export const payment = z.object({
  id: z.string(),
  method: paymentMethod,
  amount: cents,
  status: paymentStatus,
  receivedOn: z.iso.date(),
  depositedOn: z.iso.date().nullable(),
  chequeNumber: z.string().nullable(),
  bank: z.string().nullable(),
  label: z.string().nullable(),
  collectedBy: paymentCollector,
  receiptId: z.string().nullable(),
  allocation: z.object({ interest: cents, principal: cents, fees: cents }),
  /** Sent back with a change of status. */
  version: z.number().int(),
});
export type Payment = z.infer<typeof payment>;
export const PAYMENT_STATUS_LABELS: Record<z.infer<typeof paymentStatus>, string> = {
  RECEIVED: 'Reçu',
  DEPOSITED: 'Remis en banque',
  CASHED: 'Encaissé',
  BOUNCED: 'Impayé',
  RECONCILED: 'Rapproché',
  TO_RECONCILE: 'À rapprocher',
};

const day = z.iso.date({ error: 'Indiquez une date.' });
/** What any payment says. `collectedBy` missing: an application installed before 30/12/2026, which knew the firm alone. */
const anyPayment = {
  amount: enteredAmount.positive({ error: 'Indiquez un montant.' }),
  receivedOn: day,
  label: z.string().trim().max(140, atMost(140)).default(''),
  collectedBy: paymentCollector.default('FIRM'),
};
export const newPayment = z
  .discriminatedUnion('method', [
    z.object({
      method: z.literal('CHEQUE'),
      ...anyPayment,
      chequeNumber: z.string().regex(/^(\d{7})?$/, { error: 'Le numéro de chèque comporte 7 chiffres.' }),
      bank: z.string().trim().max(80, atMost(80)),
      depositedOn: day.nullable(),
    }),
    z.object({ method: z.literal('TRANSFER'), ...anyPayment, reconciled: z.boolean() }),
    z.object({ method: z.enum(['CARD', 'DIRECT_DEBIT', 'CASH', 'UNSPECIFIED']), ...anyPayment }),
  ])
  .superRefine((given, context) => {
    // The firm holds the cheque or reads the transfer; of what the creditor collected, only what is known is asked.
    if (given.collectedBy === 'CREDITOR') return;
    const missing = (path: string, message: string) => context.addIssue({ code: 'custom', path: [path], message });
    if (given.method === 'CHEQUE' && given.chequeNumber === '') missing('chequeNumber', 'Le numéro de chèque comporte 7 chiffres.');
    if (given.method === 'CHEQUE' && given.bank.length < 2) missing('bank', 'Indiquez la banque.');
    if (given.method === 'TRANSFER' && given.label === '') missing('label', 'Indiquez le libellé reçu.');
  });
export type NewPayment = z.infer<typeof newPayment>;

/**
 * Where a sending stands. Besides the mockup (« Envoyé », « Distribué »…), an e-mail reminder may be waiting, without
 * any answer of Resend, undelivered or complained about (webhooks of Resend, question 226).
 */
export const deliveryStatus = z.enum(['QUEUED', 'SENT', 'UNCERTAIN', 'DELIVERED', 'UNDELIVERED', 'COMPLAINED', 'ACKNOWLEDGED', 'FAILED']);
export const DELIVERY_LABELS: Record<z.infer<typeof deliveryStatus>, string> = {
  QUEUED: 'En attente',
  SENT: 'Envoyé',
  UNCERTAIN: 'Incertain',
  DELIVERED: 'Distribué',
  UNDELIVERED: 'Non distribué',
  COMPLAINED: 'Signalé comme indésirable',
  ACKNOWLEDGED: 'Accusé de réception reçu',
  FAILED: 'Erreur',
};
type DeliveryStatus = z.infer<typeof deliveryStatus>;
/**
 * The groups of states the key figures of « Suivi des courriers » lead to (13/12/2026): on their way, arrived (with or
 * without a signed acknowledgment), and to check (not delivered, uncertain, in error).
 */
export const DELIVERY_GROUPS = {
  ON_THE_WAY: ['QUEUED', 'SENT'],
  ARRIVED: ['DELIVERED', 'ACKNOWLEDGED'],
  TO_CHECK: ['UNDELIVERED', 'UNCERTAIN', 'FAILED', 'COMPLAINED'],
} as const satisfies Record<string, readonly DeliveryStatus[]>;
export type DeliveryGroup = keyof typeof DELIVERY_GROUPS;
export const DELIVERY_GROUP_LABELS: Record<DeliveryGroup, string> = {
  ON_THE_WAY: 'En cours d’acheminement',
  ARRIVED: 'Distribués, avec ou sans accusé de réception',
  TO_CHECK: 'À vérifier : non distribués, incertains ou en erreur',
};
/** Whether a line in that state is shown by the filter « Statut »: all of them, those of a group, or those of one state. */
export const deliveryMatches = (wanted: 'all' | DeliveryGroup | DeliveryStatus, delivery: DeliveryStatus | null): boolean =>
  wanted === 'all' ||
  (Object.hasOwn(DELIVERY_GROUPS, wanted) ? (DELIVERY_GROUPS[wanted as DeliveryGroup] as readonly string[]).includes(delivery ?? '') : delivery === wanted);
export const exchangeChannel = z.enum(['EMAIL_IN', 'EMAIL_OUT', 'CALL', 'SMS_IN', 'SMS_OUT', 'LETTER', 'REGISTERED_LETTER', 'PORTAL_IN', 'PORTAL_OUT']);
/** The service a sending leaves by (11/12/2026); a message of a colleague leaves by their own mailbox, without any. */
export const sendingProvider = z.enum(['RESEND', 'SMSPARTNER', 'MYSENDINGBOX']);
export const PROVIDER_LABELS: Record<z.infer<typeof sendingProvider>, string> = { RESEND: 'Resend', SMSPARTNER: 'SMS Partner', MYSENDINGBOX: 'MySendingBox' };
/** A file that proves a sending (11/12/2026): the proof of posting, the signed acknowledgment, or the letter as it left. */
export const sendingProof = z.object({
  /** Its document: `GET /staff/documents/:id/proof`, each reading noted in the audit. */
  id: z.string(),
  kind: z.enum(['FILING', 'ACKNOWLEDGMENT', 'COPY']),
  /** What was sent (« Courrier recommandé · mise en demeure »). */
  title: z.string(),
  provider: sendingProvider,
  date: z.iso.date(),
  tracking: z.string().nullable(),
  fileKind: z.enum(['PDF', 'PNG', 'JPEG']),
  size: z.string(),
});
export type SendingProof = z.infer<typeof sendingProof>;
export const PROOF_LABELS: Record<SendingProof['kind'], string> = {
  FILING: 'Preuve de dépôt',
  ACKNOWLEDGMENT: 'Accusé de réception signé',
  COPY: 'Copie du courrier envoyé',
};
export const exchange = z.object({
  id: z.string(),
  channel: exchangeChannel,
  title: z.string(),
  text: z.string(),
  when: z.string(),
  delivery: deliveryStatus.nullable(),
  acknowledgmentId: z.string().nullable(),
  verified: z.boolean(),
  /**
   * A call whose recording is kept (question 385): « Écouter » on the case, for the Director and the manager only, as
   * `GET /staff/calls/recordings/:id` (`id` is the call). Absent for the others.
   */
  recording: z.boolean().optional(),
  /**
   * A call whose transcription is kept (question 396, 11/12/2026): « Lire la transcription » on the case, for the Director
   * and the manager only, as `GET /staff/calls/transcripts/:id` (`id` is the call). Absent for the others.
   */
  transcript: z.boolean().optional(),
  /**
   * An e-mail or an SMS (10/12/2026): who wrote it, a colleague or the address of the other side; and its conversation in
   * E-mails or SMS when that page lists it.
   */
  author: z.string().nullable().optional(),
  thread: z
    .object({ kind: z.enum(['EMAIL', 'SMS']), id: z.string() })
    .nullable()
    .optional(),
  /** The service it left by; absent for a message received, a call or a message written from a mailbox. */
  provider: sendingProvider.optional(),
  /** A letter sent through MySendingBox outside Legarec and matched with the case (13/12/2026): the badge « Importé ». */
  imported: z.boolean().optional(),
  /**
   * The import it came from, for « Dissocier » (`DELETE /staff/letters/imports/:id/case`): for the Director and the manager,
   * and the Developer for the Director, on a case they act on. Absent for the others.
   */
  importId: z.string().optional(),
});
export type Exchange = z.infer<typeof exchange>;

/**
 * « Échanges » of Débiteurs (10/12/2026): the letters, simple or registered, the e-mails and the SMS of all the cases the
 * account reads, as the page of each case shows them.
 */
export const caseExchangeChannel = z.enum(['LETTER', 'REGISTERED_LETTER', 'EMAIL', 'SMS']);
export const CASE_EXCHANGE_CHANNEL_LABELS: Record<z.infer<typeof caseExchangeChannel>, string> = {
  LETTER: 'Courrier',
  REGISTERED_LETTER: 'LRAR',
  EMAIL: 'E-mail',
  SMS: 'SMS',
};
export const caseExchangePeriod = z.enum(['7', '30', '90', '365', 'all']);
export const CASE_EXCHANGE_PERIOD_LABELS: Record<z.infer<typeof caseExchangePeriod>, string> = {
  '7': '7 derniers jours',
  '30': '30 derniers jours',
  '90': '3 derniers mois',
  '365': '12 derniers mois',
  all: 'Toute période',
};
export const caseExchangesQuery = z.object({
  creditor: z.string().max(ID_MAX).default('all'),
  /** `POSTAL`: the letters, simple and registered, of the page « Courriers » (13/12/2026). */
  channel: z
    .enum(['all', 'POSTAL', ...caseExchangeChannel.options])
    .catch('all')
    .default('all'),
  direction: z.enum(['all', 'OUT', 'IN']).catch('all').default('all'),
  /** A state, or a group of states (`DELIVERY_GROUPS`, 13/12/2026). */
  state: z
    .enum(['all', 'ON_THE_WAY', 'ARRIVED', 'TO_CHECK', ...deliveryStatus.options])
    .catch('all')
    .default('all'),
  period: caseExchangePeriod.catch('90').default('90'),
  page: z.coerce.number().int().min(1).max(1_000).catch(1).default(1),
  size: z.coerce.number().int().min(1).max(100).catch(25).default(25),
});
export const caseExchangeItem = exchange.extend({
  caseId: z.string(),
  reference: z.string(),
  /** Shown before the number of the case (`caseLabel`); null for a person. */
  siret: z.string().nullable().optional(),
  debtor: z.string(),
  isIndividual: z.boolean(),
  creditor: z.string(),
  /** « 05/12/2026 », sent or received. */
  date: z.string(),
  /** The number La Poste follows a letter by. */
  tracking: z.string().nullable(),
});
export type CaseExchangeItem = z.infer<typeof caseExchangeItem>;
export const caseExchangeList = z.object({
  items: z.array(caseExchangeItem),
  total: z.number().int(),
  /**
   * The lines found in each state, whatever the filter « Statut » (13/12/2026): the key figures of « Suivi des courriers ».
   * Out of the lines read, as `limited` says.
   */
  counts: z.record(deliveryStatus, z.number().int().nonnegative()),
  /** More lines than are read at once: a shorter period or a filter shows the others. */
  limited: z.boolean(),
});
export type CaseExchangeList = z.infer<typeof caseExchangeList>;
/** The channel of a line, as the filter « Canal » names it. */
export const exchangeKindOf = (channel: z.infer<typeof exchangeChannel>): z.infer<typeof caseExchangeChannel> =>
  channel === 'LETTER' || channel === 'REGISTERED_LETTER' ? channel : channel.startsWith('SMS') ? 'SMS' : 'EMAIL';
/** What a line of the history is about, as its filter names it (30/12/2026). */
export const HISTORY_TOPICS = {
  REMINDERS: 'Relances et courriers',
  CALLS: 'Appels',
  MESSAGES: 'E-mails et SMS',
  PAYMENTS: 'Paiements et échéanciers',
  DOCUMENTS: 'Documents',
  NOTES: 'Notes et commentaires',
  CASE: 'Vie du dossier',
} as const;
export type HistoryTopic = keyof typeof HISTORY_TOPICS;
const TOPIC_OF_KIND: readonly (readonly [RegExp, HistoryTopic])[] = [
  [/^(REMINDER|LETTER|CAP)_/u, 'REMINDERS'],
  [/^CALL_/u, 'CALLS'],
  [/^(EMAIL|SMS|PAYMENT_LINK|PORTAL)_/u, 'MESSAGES'],
  [/^(PAYMENT|PLAN)_/u, 'PAYMENTS'],
  [/^DOCUMENT_/u, 'DOCUMENTS'],
  [/^(CASE_NOTE|CASE_COMMENT)$/u, 'NOTES'],
];
/** The topic of a line by its kind; a kind not named here is of the life of the case. */
export const historyTopicOf = (kind: string): HistoryTopic => TOPIC_OF_KIND.find(([pattern]) => pattern.test(kind))?.[1] ?? 'CASE';
export const historyEntry = z.object({
  id: z.string(),
  topic: z.enum(Object.keys(HISTORY_TOPICS) as [HistoryTopic, ...HistoryTopic[]]),
  title: z.string(),
  detail: z.string(),
  date: z.string(),
  actor: z.string(),
  onBehalfOf: z.string().nullable(),
  tone: z.enum(['danger', 'info', 'warning', 'success', 'neutral']),
});

/**
 * Why the address of a case is to check (lot 7): MySendingBox or La Poste said it wrong, or a letter came back without
 * any notice of the postman (a registered letter not collected after a notice proves nothing against the address).
 */
export const addressCheckReason = z.enum(['WRONG_ADDRESS', 'RETURNED']);
export const ADDRESS_CHECK_REASONS: Record<z.infer<typeof addressCheckReason>, string> = {
  WRONG_ADDRESS: 'adresse erronée',
  RETURNED: 'sans avis de passage',
};
/** « Courrier retourné le 05/12/2026 (adresse erronée) : adresse à vérifier ». */
export const addressCheckText = (check: { since: string; reason: z.infer<typeof addressCheckReason> }) =>
  `Courrier retourné le ${formatDate(check.since)} (${ADDRESS_CHECK_REASONS[check.reason]}) : adresse à vérifier`;
/** « Confirmer l'adresse »: the letter that came back, as the case page showed it. */
export const addressConfirmation = z.object({ sending: z.uuid() });

/** Principal + Intérêts + Frais = Total à payer ; Total à payer − Total payé = Reste à payer, in cents (17/12/2026). */
export const invoiceFigures = z.object({ principal: cents, interest: cents, fees: cents, total: cents, paid: cents, left: cents });
export type InvoiceFigures = z.infer<typeof invoiceFigures>;

/**
 * A case in an address (20/12/2026): the SIRET of its company, followed by its reference when the reader sees several cases
 * of this SIRET (`51233487100088-LGR-2026-00142`).
 */
export const CASE_KEY = /^(\d{14})(?:-(.+))?$/u;
export const caseDetail = caseListItem.extend({
  /** What follows `/debiteurs/` for this reader (`CASE_KEY`); the identifier for a person, a sole trader or without a SIRET. */
  path: z.string(),
  creditorRef: z.string(),
  /**
   * The whole case is in dispute: everything is suspended until « Lever la contestation ». False when « Contesté » only
   * comes from one of its invoices (27/12/2026), which alone is no longer claimed.
   */
  disputeHeld: z.boolean(),
  isIndividual: z.boolean(),
  principal: cents,
  interest: cents,
  fees: cents,
  remindersSent: z.number().int(),
  remindersTotal: z.number().int(),
  /**
   * Companies whose legal form is known only, computed from plain rules (questions 102 and 360), with the facts that gave
   * its level; never for an individual nor a sole trader.
   */
  risk: z.object({ level: z.enum(['HIGH', 'MEDIUM', 'LOW']), label: z.string(), reason: z.string() }).nullable(),
  contacts: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['PHONE', 'EMAIL']),
      value: z.string(),
      verified: z.boolean(),
      /** « Comptabilité », « Mobile »… as typed; whether it is the main one of its kind; where it comes from (tab « Contacts », 22/12/2026). */
      label: z.string(),
      primary: z.boolean(),
      source: coordinateSource,
    }),
  ),
  /**
   * The e-mail addresses that the application marked as wrong and that nobody touched since, with why and when: after
   * Resend (question 224, « rebond Resend le 12/11 », `cause` BOUNCE), or after Hunter.io until it was removed
   * (19/12/2026, `cause` CHECK).
   * Never written to: a collaborator may restore one.
   */
  invalidEmails: z.array(z.object({ id: z.string(), value: z.string(), note: z.string(), cause: z.enum(['BOUNCE', 'CHECK']) })),
  mainContact: z.object({ name: z.string(), title: z.string(), phone: z.string(), email: z.string(), address: z.string() }),
  aiSummary: z.object({ events: z.number().int(), updated: z.string(), lines: z.array(z.object({ k: z.string(), v: z.string() })) }).nullable(),
  /**
   * Every invoice of the case (17/12/2026), oldest first: its Legarec reference, its status, and its amounts in cents,
   * principal + interest + fees = total, total − paid = left (`amount`: the principal left, as before).
   */
  invoices: z.array(
    z.object({
      id: z.string(),
      number: z.string(),
      reference: z.string(),
      issued: z.iso.date(),
      due: z.iso.date(),
      amount: cents,
      daysLate: z.number().int(),
      state: invoiceState,
      /** What is no longer owed of its principal, once cancelled or written off (21/12/2026); 0 otherwise. */
      waived: cents,
      figures: invoiceFigures,
    }),
  ),
  /** The same figures for the whole case: « Total à payer », « Total payé », « Reste à payer » (17/12/2026). */
  totals: invoiceFigures,
  history: z.array(historyEntry),
  /** The debtor as it is known, for the Director and the manager who may correct it (question 138); null for the others. */
  correctable: z
    .object({
      name: z.string(),
      kind: z.enum(['COMPANY', 'SOLE_TRADER', 'INDIVIDUAL']),
      hasSiren: z.boolean(),
      /** What the case knows of the debtor, changed with « Modifier le débiteur » (06/12/2026). */
      details: z.object({
        siret: z.string(),
        address: z.string(),
        postalCode: z.string(),
        city: z.string(),
        contactName: z.string(),
        contactTitle: z.string(),
      }),
    })
    .nullable(),
  /**
   * A letter came back for want of a right address (lot 7, 07/12/2026): the day it came back, why, and the letter itself,
   * which « Confirmer l'adresse » names. No letter leaves until the address is confirmed or changed; null otherwise.
   */
  addressCheck: z.object({ since: z.iso.date(), reason: addressCheckReason, sending: z.string() }).nullable(),
  /**
   * The SIRET of a company or a sole trader, for the card « Entreprise » that reads the Sirene register (06/12/2026);
   * null for an individual, a debtor without SIRET, or one forgotten.
   */
  register: z.object({ kind: z.enum(['COMPANY', 'SOLE_TRADER']), siret: z.string().regex(/^\d{14}$/u) }).nullable(),
  exchanges: z.array(exchange),
  payments: z.array(payment),
  /** Files that prove its sendings, the most recent first (11/12/2026). */
  proofs: z.array(sendingProof),
  /** Documents of the case: the list itself is `POST /staff/documents/search?case=`. */
  documentCount: z.number().int().nonnegative(),
  mandate: z.object({ sector: z.string(), terms: z.array(z.object({ label: z.string(), value: z.string() })) }),
  otherClaims: z.array(z.object({ creditor: z.string(), invoices: z.number().int(), amount: cents })),
  /** The name of the scenario the case follows (13/12/2026), and its steps. */
  scenarioName: z.string(),
  scenario: z.array(z.object({ label: z.string(), when: z.string(), state: z.enum(['DONE', 'NEXT', 'TODO']) })),
  firstLetter: z.object({ reference: z.string(), date: z.iso.date() }).nullable(),
  contactLimit: z.string().nullable(),
  /** A collective procedure of the debtor published at the BODACC and not lifted for the case: nothing asks for a payment. */
  insolvency: caseInsolvency.nullable(),
  /** The announcements of the BODACC that name the debtor, and the score drawn from them (17/12/2026). */
  bodacc: debtorBodacc,
  /** The company debtor as the register of companies knew it at its last reading (19/12/2026); null otherwise. */
  company: companyRecord.nullable(),
  /** « Demander au créancier » (07/12/2026): the active accounts of the creditor's space, each told by e-mail; 0, nobody could read it. */
  creditorAccounts: z.number().int().nonnegative(),
  /** The main contact of the creditor, asked by e-mail when its space has no active account (question 351); null without an address. */
  creditorContact: z.object({ id: z.string(), name: z.string(), email: z.string() }).nullable(),
  /** The requests of the case, open ones first; a cancelled one is not shown. */
  creditorRequests: z.array(creditorRequestItem),
  /** « Rédiger avec l'IA » in « Demander au créancier » may be asked: the assistant in service and « Demandes au créancier » on. */
  creditorRequestAi: z.boolean(),
  /** « Résumer la conversation avec l'IA » in « Ajouter une note » (29/12/2026): the assistant in service and « Notes de suivi » on. */
  noteAi: z.boolean(),
});
export type CaseDetail = z.infer<typeof caseDetail>;
/** No code when none of the keys opens it any more. */
/** `closed`: shown read only, never renewed from a closed case (question 140). */
/**
 * `identifier`: what the debtor types with the code (21/12/2026), the SIREN of a company or a sole trader, the reference of
 * the case for an individual; null when the SIREN is unknown. `portalUrl`: the address of the payment portal, by the
 * personal link that fills the identifier in, never the code (30/12/2026); the address alone while the space does not open.
 */
export const accessCodeResponse = z.object({
  code: z.string().nullable(),
  version: z.number().int(),
  closed: z.boolean(),
  identifier: z.object({ kind: z.enum(['SIREN', 'REFERENCE']), value: z.string() }).nullable(),
  portalUrl: z.url(),
});
export type AccessCodeResponse = z.infer<typeof accessCodeResponse>;
/** The code that was on the screen when it was confirmed. */
export const renewedCode = z.object({ version: z.number().int().positive().max(1_000_000) });
export const gdprRequestKind = z.enum(['ACCESS', 'RECTIFICATION', 'OBJECTION', 'ERASURE']);
export const GDPR_LABELS: Record<z.infer<typeof gdprRequestKind>, string> = {
  ACCESS: 'Accès',
  RECTIFICATION: 'Rectification',
  OBJECTION: 'Opposition',
  ERASURE: 'Effacement',
};

// ---------------------------------------------------------------- Debtor and invoices (validated proposal 2)

export const caseSearchQuery = z.object({
  creditor: z.string().max(ID_MAX).default('all'),
  status: caseFilter.default('all'),
  officer: z.string().max(ID_MAX).default('all'),
  age: z.enum(['', '0-30', '31-60', '61-90', '90+']).catch('').default(''),
  /** « Score BODACC » (17/12/2026): a level, or NONE for the debtors without a score. */
  score: bodaccFilter.catch('').default(''),
  /** « Fiche » (23/12/2026): the open cases that lack something, whatever it is (ANY) or one thing. */
  missing: z
    .enum(['', 'ANY', ...caseGap.options])
    .catch('')
    .default(''),
});
export const debtorKind = z.enum(['COMPANY', 'SOLE_TRADER', 'INDIVIDUAL']);
export const DEBTOR_KIND_LABELS: Record<z.infer<typeof debtorKind>, string> = {
  COMPANY: 'Entreprise',
  SOLE_TRADER: 'Entrepreneur individuel',
  INDIVIDUAL: 'Particulier',
};
/** Legal categories of INSEE that the form proposes; another one comes from the directory of companies. */
export const LEGAL_FORMS: Record<string, string> = {
  '1000': 'Entrepreneur individuel',
  '5202': 'SNC',
  '5498': 'EURL',
  '5499': 'SARL',
  '5599': 'SA',
  '5710': 'SAS',
  '5720': 'SASU',
  '5785': 'SELAS',
  '6540': 'SCI',
  '9220': 'Association déclarée',
};
/** One line: neither PostgreSQL nor a letter takes a control character. */
const line = (max: number) =>
  z
    .string()
    .trim()
    .max(max, atMost(max))
    .regex(/^\P{Cc}*$/u, { error: 'Retirez les caractères invisibles.' });
const typed = (max: number, error: string) => line(max).min(1, { error });
const optionalText = line;
const digitsOf = (value: string) => value.replace(/\s/gu, '');
/** « 512 334 871 00088 » or « 512 334 871 ». */
export const isCompanyNumber = (value: string) => isValidSiret(value) || isValidSiren(value);
export const sirenOfNumber = (value: string) => (digitsOf(value).length === 14 ? sirenOf(value) : digitsOf(value));

export const caseInvoice = z
  .object({
    /** Left empty, drawn from the reference of the case; one already known of the creditor becomes its reference (06/12/2026). */
    number: optionalText(60),
    externalRef: optionalText(60),
    issuedOn: z.iso.date({ error: 'Indiquez la date d’émission.' }),
    dueOn: z.iso.date({ error: 'Indiquez l’échéance.' }),
    amount: enteredAmount.positive({ error: 'Indiquez un montant.' }),
    left: enteredAmount.positive({ error: 'Indiquez le reste dû.' }),
  })
  .refine((invoice) => invoice.dueOn >= invoice.issuedOn, { path: ['dueOn'], error: 'L’échéance doit suivre l’émission.' })
  .refine((invoice) => invoice.left <= invoice.amount, { path: ['left'], error: 'Au plus le montant de la facture.' });
export type CaseInvoice = z.infer<typeof caseInvoice>;
export const caseInvoices = z.array(caseInvoice).min(1, { error: 'Ajoutez au moins une facture.' }).max(50, { error: 'Cinquante factures au plus.' });
const newContact = z.object({
  kind: coordinateKind,
  label: typed(40, 'Indiquez le libellé.'),
  value: typed(254, 'Saisissez une valeur.'),
  primary: z.boolean(),
});
const newContacts = z
  .array(newContact)
  .max(20)
  .superRefine((items, context) => {
    items.forEach((item, index) => {
      const before = items.slice(0, index).map((other, position) => ({ ...other, id: String(position), status: 'NEW' as const, note: '' }));
      const message = checkCoordinate(
        item.kind,
        item.value,
        before.filter((other) => other.kind === item.kind),
        null,
      );
      if (message) context.addIssue({ code: 'custom', path: [index, 'value'], message });
      if (item.primary && items.some((other, position) => position < index && other.primary && other.kind === item.kind))
        context.addIssue({ code: 'custom', path: [index, 'primary'], message: 'Un seul contact principal par type.' });
    });
  });
/** What the confirmation showed: refused when it is not what is recorded. */
const expectedTotals = z.object({ principal: cents.min(0).max(100_000_000_000), invoices: z.number().int().min(0).max(50) });
const totalsMatch = (value: { invoices: CaseInvoice[]; expected: { principal: number; invoices: number } }) =>
  value.expected.invoices === value.invoices.length && value.expected.principal === value.invoices.reduce((sum, invoice) => sum + invoice.left, 0);

export const newCase = z
  .object({
    creditorId: z.string().min(1, { error: 'Choisissez le créancier.' }).max(ID_MAX),
    /** The mandate that was shown. */
    mandateId: z.string().min(1).max(ID_MAX),
    externalReference: optionalText(60),
    kind: debtorKind,
    /** SIRET or SIREN (an import may only know the SIREN; the form of the team asks for the SIRET, 06/12/2026); empty for an individual. */
    number: z.string().trim().max(20),
    name: typed(150, 'Indiquez le nom.'),
    nameConfirmed: z.literal(true, { error: 'Confirmez le nom du débiteur.' }),
    legalForm: z.string().regex(/^(?:\d{4})?$/u, { error: 'Choisissez la forme juridique.' }),
    address: typed(300, 'Indiquez l’adresse.'),
    postalCode: z.string().regex(/^\d{5}$/u, { error: 'Le code postal comporte 5 chiffres.' }),
    city: typed(120, 'Indiquez la ville.'),
    contactName: optionalText(120),
    contactTitle: optionalText(120),
    contacts: newContacts,
    invoices: caseInvoices,
    scenario: scenarioCode,
    /** A scenario created by the firm (13/12/2026); null for the one of the catalogue that `scenario` names. */
    scenarioId: z.string().max(ID_MAX).nullish(),
    /** For whoever opens it; given to someone else by another action. */
    toMe: z.boolean(),
    expected: expectedTotals,
  })
  .refine((value) => (value.kind === 'INDIVIDUAL' ? value.number === '' : isCompanyNumber(value.number)), {
    path: ['number'],
    error: 'Ce SIRET n’est pas valide (14 chiffres).',
  })
  .refine((value) => value.kind !== 'INDIVIDUAL' || value.legalForm === '', { path: ['legalForm'], error: 'Un particulier n’a pas de forme juridique.' })
  .refine(totalsMatch, { path: ['expected'], error: 'Le total a changé : vérifiez les factures.' });
export type NewCase = z.infer<typeof newCase>;
export const caseOpened = z.object({ id: z.string(), reference: z.string() });
export const addedInvoices = z
  .object({ version: z.number().int().positive().max(1_000_000), invoices: caseInvoices, expected: expectedTotals })
  .refine(totalsMatch, { path: ['expected'], error: 'Le total a changé : vérifiez les factures.' });
/** Before a case is opened: what the person may know of it, and nothing else. */
export const caseCheck = z.object({ creditorId: z.string().min(1).max(ID_MAX), number: z.string().trim().max(20) });
export const caseCheckResult = z.object({
  mandate: z
    .object({
      id: z.string(),
      since: z.iso.date(),
      scenario: scenarioCode,
      scenarioId: z.string().nullable(),
      fixedIndemnity: z.boolean(),
      terms: z.array(z.object({ label: z.string(), value: z.string() })),
      hasContract: z.boolean(),
    })
    .nullable(),
  /** The debtor of that number, when the person already reads one of its cases. */
  known: z.object({ name: z.string(), kind: debtorKind }).nullable(),
  /** The next one, when none is in force. */
  startsOn: z.iso.date().nullable(),
  open: z
    .object({ id: z.string(), reference: z.string(), name: z.string(), version: z.number().int(), officer: z.string().nullable(), canAct: z.boolean() })
    .nullable(),
  others: z.array(z.object({ creditor: z.string(), invoices: z.number().int() })),
});
export type CaseCheckResult = z.infer<typeof caseCheckResult>;
export const caseChoices = z.object({
  creditors: z.array(z.object({ id: z.string(), name: z.string() })),
  officers: z.array(z.object({ id: z.string(), name: z.string() })),
  mayAssign: z.boolean(),
});

/** The name and the kind of a debtor, corrected for all its cases (question 138); `seen`: the name that was shown. */
export const debtorCorrection = z.object({ kind: debtorKind, name: typed(150, 'Indiquez le nom.'), seen: z.string().max(300) });
/**
 * The SIRET, the address and the person to speak to of the debtor of a case (« Modifier le débiteur », 06/12/2026): the
 * Director and the Collection manager, from a case they act on. A company is known by its SIRET (06/12/2026).
 */
export const debtorDetails = z.object({
  siret: z
    .string()
    .trim()
    .max(20)
    .refine((value) => value === '' || isValidSiret(value), { error: 'Ce SIRET n’est pas valide (14 chiffres).' }),
  address: typed(300, 'Indiquez l’adresse.'),
  postalCode: z.string().regex(/^\d{5}$/u, { error: 'Le code postal comporte 5 chiffres.' }),
  city: typed(120, 'Indiquez la ville.'),
  contactName: optionalText(120),
  contactTitle: optionalText(120),
});
/** A note of the team in the history of a case, never shown to the creditor (« Ajouter une note » of the mockup). */
/** The status of an invoice chosen from the case page (17/12/2026); « Annuler » sends back the one before. */
export const invoiceStateChange = z.object({ state: invoiceState });
/**
 * `visibleToCreditor` (21/12/2026): off, the note stays in the team; on, the creditor reads it in its space and in its monthly
 * report. The history is append-only: once written, neither the text nor who reads it changes.
 */
export const caseNote = z.object({
  text: z.string().trim().min(1, { error: 'Écrivez la note.' }).max(5000),
  visibleToCreditor: z.boolean().default(false),
  /** The summary of the assistant shown for this note (29/12/2026), and whether it was applied: its journal says what became of it. */
  draft: z.object({ id: z.string().min(1).max(ID_MAX), applied: z.boolean() }).optional(),
});
/** The kind of a note in the history, and its title: for the team, then as the creditor reads one written for it. */
export const CASE_NOTE_KIND = 'CASE_NOTE';
export const CASE_NOTE_TITLES = { team: 'Note', creditor: 'Note visible du créancier', portal: 'Note du cabinet' } as const;

// ---------------------------------------------------------------- « Lever la contestation » (question 305, 07/12/2026)

/** Why a dispute is lifted: the history never takes a text typed, PostgreSQL checks the list again (app.lift_dispute). */
export const DISPUTE_LIFT_REASONS = ['Contestation non fondée', 'Avoir reçu du créancier', 'Accord trouvé avec le débiteur'] as const;
export type DisputeLiftReason = (typeof DISPUTE_LIFT_REASONS)[number];
export const disputeLiftBody = z.object({ reason: z.enum(DISPUTE_LIFT_REASONS) });

/** Why a case is held at the request of its creditor (21/12/2026): the same list in PostgreSQL (app.hold_case). */
export const HOLD_REASONS = [
  'Négociation directe avec le débiteur',
  'Geste commercial en cours',
  'Vérification par le créancier',
  'Autre demande du créancier',
] as const;
export type HoldReason = (typeof HOLD_REASONS)[number];
export const caseHoldBody = z.object({ reason: z.enum(HOLD_REASONS) });
