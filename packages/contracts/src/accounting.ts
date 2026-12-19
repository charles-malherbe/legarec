import { z } from 'zod';
import { csvAmount, csvDay, type Block } from './exports';
import { ID_MAX } from './limits';
import { cents } from './money';

/**
 * Comptabilité (request of the user, 17/12/2026; answers in DECISIONS.md): « Commission », the commission invoiced apart
 * from a switch-over chosen by the Director, monthly by creditor; « Banque », the dedicated account read (GoCardless Bank
 * Account Data, or a statement imported) and its credits associated with the payments of the cases. Page `/comptabilite`,
 * group « Finances », the same rights as Facturation.
 */
export const ACCOUNTING_TABS = [
  { key: 'commission', label: 'Commission' },
  { key: 'banque', label: 'Banque' },
] as const;
export type AccountingTab = (typeof ACCOUNTING_TABS)[number]['key'];

const id = z.string().min(1).max(ID_MAX);
const day = z.iso.date();

// ---------------------------------------------------------------- Commission

export const commissionLineKind = z.enum(['COMMISSION', 'CLAWBACK']);
export const COMMISSION_LINE_LABELS: Record<z.infer<typeof commissionLineKind>, string> = {
  COMMISSION: 'Commission',
  CLAWBACK: 'Reprise (chèque impayé)',
};
export const commissionLine = z.object({
  id: z.string(),
  kind: commissionLineKind,
  caseId: z.string(),
  reference: z.string(),
  /** Null once the case is anonymized. Never printed on the invoice: the reference stands for the case. */
  debtor: z.string().nullable(),
  paidOn: day,
  amount: cents,
  rateBp: z.number().int(),
  /** Before tax; negative for a reprise. */
  commission: cents,
  /** False: the payment is no longer final (a cheque bounced before the invoice); left out at the issuance. */
  live: z.boolean(),
});
export type CommissionLine = z.infer<typeof commissionLine>;
export const commissionDraft = z.object({
  id: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  coversUntil: day,
  preparedAt: z.string(),
  lines: z.array(commissionLine),
  /** What the issuance would invoice: the live lines, VAT 20 % rounded on the total. */
  net: cents,
  vat: cents,
  gross: cents,
  count: z.number().int(),
});
export type CommissionDraft = z.infer<typeof commissionDraft>;
export const commissionData = z.object({
  switchOn: day.nullable(),
  drafts: z.array(commissionDraft),
  issued: z.array(z.object({ id: z.string(), number: z.string(), creditor: z.string(), issuedOn: day, gross: cents, lines: z.number().int() })),
});
export type CommissionData = z.infer<typeof commissionData>;
/** « Émettre la facture »: what the confirmation showed; anything else and nothing is issued (409). */
export const commissionIssue = z.object({
  expectedGross: z.number().int().min(1).max(100_000_000_000),
  expectedLines: z.number().int().min(1).max(5000),
});
export const commissionIssued = z.object({ id: z.string(), number: z.string() });

/** The totals of a draft as the API issues it: the live lines, VAT 20 % rounded on the total. */
export function commissionTotals(lines: readonly Pick<CommissionLine, 'commission' | 'live'>[]) {
  const kept = lines.filter((line) => line.live);
  const net = kept.reduce((sum, line) => sum + line.commission, 0);
  const vat = Math.round(net * 0.2);
  return { net, vat, gross: net + vat, count: kept.length };
}

/** « Date de bascule » (Paramètres › Facturation): the Director alone. */
export const commissionSwitch = z.object({
  switchOn: day.nullable(),
  setAt: z.string().nullable(),
  setBy: z.string().nullable(),
  /** The first day it may take (the day after the last payment whose fee a remittance withheld); null: any. */
  earliest: day.nullable(),
  /** The last day it may take (the first payment already in a commission); null: any. */
  latest: day.nullable(),
  /** A commission exists: the switch-over can no longer be removed. */
  invoiced: z.boolean(),
  canChange: z.boolean(),
});
export type CommissionSwitch = z.infer<typeof commissionSwitch>;
export const commissionSwitchBody = z.object({ switchOn: day.nullable(), expected: day.nullable() });

// ---------------------------------------------------------------- Bank

export const bankStatus = z.enum(['TO_MATCH', 'PENDING', 'MATCHED', 'OUT_OF_SCOPE']);
export type BankStatus = z.infer<typeof bankStatus>;
export const BANK_STATUS_LABELS: Record<BankStatus, string> = {
  TO_MATCH: 'À associer',
  PENDING: 'Rapprochement en cours',
  MATCHED: 'Rapproché',
  OUT_OF_SCOPE: 'Hors recouvrement',
};
/** Why a proposal is made, in the order of their weight. */
export const MATCH_REASONS = ['REFERENCE', 'TRANSFER', 'INSTALLMENT', 'IBAN', 'NAME'] as const;
export type MatchReason = (typeof MATCH_REASONS)[number];
export const MATCH_REASON_LABELS: Record<MatchReason, string> = {
  REFERENCE: 'Référence du dossier dans le libellé',
  TRANSFER: 'Virement à rapprocher du même montant',
  INSTALLMENT: 'Montant d’une échéance',
  IBAN: 'Compte déjà vu pour ce dossier',
  NAME: 'Nom proche du débiteur',
};
export const matchMode = z.enum(['RECONCILE', 'RECORD']);
export type MatchMode = z.infer<typeof matchMode>;
export const bankProposal = z.object({
  caseId: z.string(),
  reference: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  /** 0 to 100. */
  score: z.number().int(),
  reasons: z.array(z.enum(MATCH_REASONS)),
  /** RECONCILE: its transfer « À rapprocher » of the same amount; RECORD: a new transfer, reconciled. */
  mode: matchMode,
  canAct: z.boolean(),
});
export type BankProposal = z.infer<typeof bankProposal>;
export const bankTransaction = z.object({
  id: z.string(),
  bookedOn: day,
  /** Signed: a debit is negative. */
  amount: cents,
  counterparty: z.string(),
  text: z.string(),
  source: z.enum(['FEED', 'FILE']),
  status: bankStatus,
  version: z.number().int(),
  failure: z.string().nullable(),
  match: z
    .object({
      caseId: z.string(),
      reference: z.string(),
      debtor: z.string().nullable(),
      kind: z.enum(['AUTO', 'MANUAL']),
      mode: matchMode,
      applyAfter: z.string().nullable(),
      decidedBy: z.string().nullable(),
      canAct: z.boolean(),
    })
    .nullable(),
  proposals: z.array(bankProposal),
});
export type BankTransaction = z.infer<typeof bankTransaction>;
export const bankConnectionStatus = z.enum(['PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED', 'FAILED']);
export const BANK_CONNECTION_LABELS: Record<z.infer<typeof bankConnectionStatus>, string> = {
  PENDING: 'Accord de la banque attendu',
  ACTIVE: 'Connectée',
  EXPIRED: 'Accord expiré',
  REVOKED: 'Déconnectée',
  FAILED: 'Échec de la connexion',
};
export const bankConnection = z.object({
  id: z.string(),
  provider: z.enum(['GOCARDLESS', 'SIMULATED']),
  institution: z.string(),
  status: bankConnectionStatus,
  /** The page of the bank where the Director gives the consent, while it is awaited. */
  link: z.string().nullable(),
  consentUntil: day.nullable(),
  lastSyncedAt: z.string().nullable(),
  failure: z.string().nullable(),
});
export type BankConnection = z.infer<typeof bankConnection>;
/**
 * Pointage des virements sur les factures (request of the user, 18/12/2026, DECISIONS.md), behind « Pointage des virements »
 * of Paramètres techniques › Banque: « Désactivé » (the routes below answer 409 BANK_MATCHING_OFF), « Propositions » (lists,
 * proposals, CSV import, export), « Automatique » (besides, the sure credits pointed by the application where a transfer
 * « À rapprocher » waits).
 */
export const bankMatchingMode = z.enum(['OFF', 'PROPOSALS', 'AUTO']);
export type BankMatchingMode = z.infer<typeof bankMatchingMode>;
export const BANK_MATCHING_OPTIONS = ['Désactivé', 'Propositions', 'Automatique'] as const;
export const bankMatchingOf = (value: unknown): BankMatchingMode => (value === 'Automatique' ? 'AUTO' : value === 'Propositions' ? 'PROPOSALS' : 'OFF');
export const bankData = z.object({
  connection: bankConnection.nullable(),
  /** « Production » of Paramètres techniques › Banque, with its two keys; otherwise simulated. */
  provider: z.enum(['GOCARDLESS', 'SIMULATED']),
  /** « Pointage des virements »: the screen shows the proposals and what comes with them unless « Désactivé » (18/12/2026). */
  matching: bankMatchingMode,
  /**
   * « Simulé » in production with no operation read nor imported yet: the page shows its examples (19/12/2026), as the page
   * Appels. False as soon as there is an operation of the firm to show.
   */
  demo: z.boolean(),
  imports: z.number().int(),
  transactions: z.array(bankTransaction),
});
export type BankData = z.infer<typeof bankData>;

/** The identifier of a bank at GoCardless (`BNP_PARIBAS_BNPAFRPP`), chosen on the page. */
export const bankConnectBody = z.object({ institution: z.string().regex(/^[A-Za-z0-9_-]{2,100}$/u, { error: 'Choisissez la banque.' }) });
export const bankDisconnectBody = z.object({ connectionId: id });
/** « Associer »: the case, how (as the proposal said) and the amount and version shown. */
export const bankMatchBody = z.object({
  caseId: id,
  mode: matchMode,
  expectedAmount: z.number().int().min(1).max(100_000_000_000),
  version: z.number().int().min(1).max(1_000_000),
  /** The invoices of the case it pays, when the colleague names them (18/12/2026); optional: the screens of 17/12 do not. */
  invoiceIds: z.array(id).min(1).max(20).optional(),
});
export const bankVersionBody = z.object({ version: z.number().int().min(1).max(1_000_000) });
export const bankMatched = z.object({ applyAfter: z.string() });
export const bankImported = z.object({ added: z.number().int(), duplicates: z.number().int() });
/** A statement: CAMT.053 (XML), OFX or CSV (18/12/2026), 5 Mo at most. */
export const BANK_FILE_MAX_BYTES = 5 * 1024 * 1024;
export const bankFileBody = z.custom<Uint8Array>((value) => value instanceof Uint8Array && value.byteLength > 0 && value.byteLength <= BANK_FILE_MAX_BYTES, {
  error: 'Ce relevé est vide ou dépasse 5 Mo.',
});

/** A few banks offered first (GoCardless identifiers); any other identifier can be typed. */
export const BANK_INSTITUTIONS = [
  { id: 'BNP_PARIBAS_BNPAFRPP', label: 'BNP Paribas' },
  { id: 'SOCIETE_GENERALE_SOGEFRPP', label: 'Société Générale' },
  { id: 'CREDIT_AGRICOLE_AGRIFRPP', label: 'Crédit Agricole' },
  { id: 'LCL_CRLYFRPP', label: 'LCL' },
  { id: 'CIC_CMCIFRPP', label: 'CIC' },
  { id: 'CREDIT_MUTUEL_CMCIFR2A', label: 'Crédit Mutuel' },
  { id: 'BANQUE_POPULAIRE_CCBPFRPP', label: 'Banque Populaire' },
  { id: 'CAISSE_EPARGNE_CEPAFRPP', label: 'Caisse d’Épargne' },
  { id: 'LA_BANQUE_POSTALE_PSSTFRPP', label: 'La Banque Postale' },
] as const;

/** The reference of a case as a debtor types it in a transfer: LGR-2026-00012. */
export const CASE_REFERENCE = /\bLGR-\d{4}-\d{5}\b/giu;
export const referencesIn = (text: string): string[] => [...new Set([...text.matchAll(CASE_REFERENCE)].map((found) => found[0].toUpperCase()))];

// ---------------------------------------------------------------- Pointing on the invoices (18/12/2026)

/** « Écart toléré » until the firm changes it: 5,00 €, proposed only, never pointed by itself. */
export const BANK_TOLERANCE_DEFAULT = '5,00';
/** The most it may be: a gap beyond is no fee nor rounding. */
export const BANK_TOLERANCE_MAX_EUROS = 100;

/** The rule that led a credit to its case, in the order they are tried. */
export const bankRule = z.enum(['INVOICE_NUMBER', 'KNOWN_PAYER', 'CASE_REFERENCE', 'PROPOSAL', 'MANUAL']);
export type BankRule = z.infer<typeof bankRule>;
export const BANK_RULE_LABELS: Record<BankRule, string> = {
  INVOICE_NUMBER: 'Numéro de facture dans le libellé',
  KNOWN_PAYER: 'Payeur reconnu et montant exact',
  CASE_REFERENCE: 'Référence du dossier dans le libellé',
  PROPOSAL: 'Proposition validée',
  MANUAL: 'Pointage manuel',
};
/** Why a proposal is only a proposal. */
export const proposalReason = z.enum(['EXACT', 'SEVERAL_INVOICES', 'GAP', 'PARTIAL']);
export type ProposalReason = z.infer<typeof proposalReason>;
export const PROPOSAL_REASON_LABELS: Record<ProposalReason, string> = {
  EXACT: 'Montant exact, plusieurs factures possibles',
  SEVERAL_INVOICES: 'Couvre plusieurs factures du même débiteur',
  GAP: 'Petit écart (frais, arrondi)',
  PARTIAL: 'Paiement partiel',
};
export const invoiceProposal = z.object({
  caseId: z.string(),
  caseReference: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  invoices: z.array(z.object({ id: z.string(), number: z.string(), reference: z.string(), dueOn: day, left: cents })),
  rule: bankRule,
  reason: proposalReason,
  /** Credit minus what is left of the invoices: positive, more was paid. */
  gap: z.number().int(),
  /** A sure credit (rules 1 or 2) that the application cannot point alone: no transfer « À rapprocher » waits. */
  sure: z.boolean(),
  mode: matchMode,
  canAct: z.boolean(),
});
export type InvoiceProposal = z.infer<typeof invoiceProposal>;
export const bankProposals = z.object({
  matching: bankMatchingMode,
  /** « Écart toléré », in cents. */
  tolerance: cents,
  credits: z.array(
    z.object({
      id: z.string(),
      bookedOn: day,
      amount: cents,
      counterparty: z.string(),
      text: z.string(),
      version: z.number().int(),
      status: z.enum(['PROPOSED', 'UNIDENTIFIED']),
      proposals: z.array(invoiceProposal),
    }),
  ),
});
export type BankProposals = z.infer<typeof bankProposals>;

/** « Virements » by status (500 at most), newest first; the period in days of Paris. */
export const bankListQuery = z.object({
  status: bankStatus.optional(),
  from: day.optional(),
  to: day.optional(),
  size: z.coerce.number().int().min(1).max(500).catch(200).default(200),
});
export const bankListItem = z.object({
  id: z.string(),
  bookedOn: day,
  amount: cents,
  counterparty: z.string(),
  text: z.string(),
  source: z.enum(['FEED', 'FILE']),
  status: bankStatus,
  version: z.number().int(),
  failure: z.string().nullable(),
  kind: z.enum(['AUTO', 'MANUAL']).nullable(),
  mode: matchMode.nullable(),
  rule: bankRule.nullable(),
  invoiceIds: z.array(z.string()),
  applyAfter: z.string().nullable(),
  decidedAt: z.string().nullable(),
  decidedBy: z.string().nullable(),
  caseId: z.string().nullable(),
  reference: z.string().nullable(),
  debtor: z.string().nullable(),
});
export type BankListItem = z.infer<typeof bankListItem>;
export const bankList = z.object({ items: z.array(bankListItem) });

/** « Factures impayées »: what is left of each, and how many days late (Paris). */
export const unpaidInvoice = z.object({
  id: z.string(),
  caseId: z.string(),
  caseReference: z.string(),
  number: z.string(),
  reference: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  issuedOn: day,
  dueOn: day,
  principal: cents,
  left: cents,
  daysLate: z.number().int(),
});
export type UnpaidInvoice = z.infer<typeof unpaidInvoice>;
export const bankUnpaidInvoices = z.object({ items: z.array(unpaidInvoice), left: cents });

/** « Valider » a proposal: the case and invoices it showed, the rule, how, and the amount and version shown. */
export const bankAcceptBody = z.object({
  caseId: id,
  invoiceIds: z.array(id).min(1).max(20),
  rule: z.enum(['INVOICE_NUMBER', 'KNOWN_PAYER', 'CASE_REFERENCE', 'PROPOSAL']),
  mode: matchMode,
  expectedAmount: z.number().int().min(1).max(100_000_000_000),
  version: z.number().int().min(1).max(1_000_000),
});
/** « Rejeter » a proposal: that case is never proposed again for this credit. */
export const bankRejectBody = z.object({ caseId: id, version: z.number().int().min(1).max(1_000_000) });
/** « Synchroniser maintenant »: nothing to say; a field the API does not know is dropped, as everywhere. */
export const bankSyncBody = z.object({});
export const bankSynced = z.object({ queued: z.boolean() });

/** « Exporter le rapprochement » for the accountant: a period of 400 days at most, CSV by default. */
export const bankExportQuery = z.object({
  from: day,
  to: day,
  format: z.enum(['xlsx', 'csv']).catch('csv').default('csv'),
});
export interface ReconciliationRow {
  bookedOn: string;
  amount: number;
  counterparty: string;
  text: string;
  status: BankStatus;
  rule: BankRule | null;
  kind: 'AUTO' | 'MANUAL' | null;
  caseReference: string | null;
  debtor: string | null;
  creditor: string | null;
  invoices: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  lastAction: string | null;
}
const LAST_ACTION_LABELS: Record<string, string> = {
  AUTO_MATCHED: 'Pointé par l’application',
  MATCHED: 'Pointé par un collaborateur',
  REJECTED: 'Proposition rejetée',
  UNDONE: 'Pointage annulé',
  APPLIED: 'Rapproché',
  NOT_APPLIED: 'Non appliqué',
};
/** One line per operation of the period, oldest first: what the accountant reads beside the statement. */
export function reconciliationBlocks(rows: readonly ReconciliationRow[], dayOfMoment: (iso: string) => string): Block[] {
  return [
    {
      header: ['Date', 'Montant', 'Émetteur', 'Libellé', 'Statut', 'Règle', 'Dossier', 'Débiteur', 'Créancier', 'Factures', 'Dernière action', 'Par', 'Le'],
      rows: rows.map((row) => [
        csvDay(row.bookedOn),
        csvAmount(row.amount),
        row.counterparty,
        row.text,
        BANK_STATUS_LABELS[row.status],
        row.rule ? (row.kind === 'AUTO' && row.rule !== 'MANUAL' ? `${BANK_RULE_LABELS[row.rule]} (automatique)` : BANK_RULE_LABELS[row.rule]) : '',
        row.caseReference ?? '',
        row.debtor ?? '',
        row.creditor ?? '',
        row.invoices ?? '',
        row.lastAction ? (LAST_ACTION_LABELS[row.lastAction] ?? '') : '',
        row.lastAction ? (row.decidedBy ?? 'Application') : '',
        row.decidedAt ? dayOfMoment(row.decidedAt) : '',
      ]),
    },
  ];
}
