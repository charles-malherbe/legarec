import { z } from 'zod';
import { PAYMENT_METHOD_LABELS, paymentMethod, type PaymentMethod } from './cases';
import { cents } from './money';

/**
 * Remittances to the creditors (docs/propositions, « Validation des reversements »). READY: paid in this batch.
 * BELOW_MINIMUM: under the threshold, deferred as the mandate allows. NO_ACCOUNT: no confirmed account (C3). NO_MANDATE:
 * a payment of a case without mandate, whose commission cannot be computed. RETAINED: kept out with a reason (R7). PAID.
 */
export const remittanceState = z.enum(['READY', 'BELOW_MINIMUM', 'NO_ACCOUNT', 'NO_MANDATE', 'RETAINED', 'PAID']);
export type RemittanceState = z.infer<typeof remittanceState>;
export const REMITTANCE_STATE_LABELS: Record<RemittanceState, string> = {
  READY: 'Prêt',
  BELOW_MINIMUM: 'Sous le seuil',
  NO_ACCOUNT: 'Compte manquant',
  NO_MANDATE: 'Mandat manquant',
  RETAINED: 'Retenu',
  PAID: 'Versé',
};

export const remittanceRow = z.object({
  creditorId: z.string(),
  creditor: z.string(),
  state: remittanceState,
  payments: z.number().int(),
  /** Cheques cashed and transfers reconciled, not yet remitted, until the day before. */
  collected: cents,
  /** Commission of the mandate and opening fees: before tax, tax, with tax (retained with tax, R1). */
  feesNet: cents,
  feesVat: cents,
  feesGross: cents,
  /** Credit notes given back with this remittance (question 69, V2), included in `toPay`. */
  credits: cents,
  /** Cheques unpaid after a previous remittance, taken back from this one (question 297), deducted in `toPay`. */
  clawbacks: cents,
  toPay: cents,
  /** The confirmed account the transfer goes to, sent back at the validation; masked, the whole IBAN shown on request (C3). */
  accountId: z.string().nullable(),
  account: z.string().nullable(),
  invoice: z.string().nullable(),
  reason: z.string().nullable(),
});
export type RemittanceRow = z.infer<typeof remittanceRow>;

export const remittanceDraft = z.object({
  until: z.iso.date(),
  rows: z.array(remittanceRow),
  /** What the READY rows add up to: the values the validation expects. */
  total: cents,
  transfers: z.number().int(),
});

export const remittanceBatch = z.object({
  id: z.string(),
  until: z.iso.date(),
  status: z.enum(['VALIDATED', 'PAID']),
  total: cents,
  transfers: z.number().int(),
  validatedAt: z.string(),
  validatedBy: z.string(),
  paidOn: z.iso.date().nullable(),
  rows: z.array(remittanceRow),
});
export const remittanceBatches = z.object({ items: z.array(remittanceBatch.omit({ rows: true })) });

/**
 * « Détail des encaissements » of a creditor in a batch (lot S): each payment behind its row, and each opening fee taken
 * once (question 156). `debtor` null: a case anonymized. `feeVat` null in the batch to validate: the tax is that of the
 * invoice, computed at the validation.
 */
export const remittanceLine = z.object({
  kind: z.enum(['PAYMENT', 'OPENING_FEE']),
  /** Day the payment was received; null for an opening fee. */
  on: z.iso.date().nullable(),
  reference: z.string(),
  externalReference: z.string().nullable(),
  debtor: z.string().nullable(),
  method: paymentMethod.nullable(),
  /** Collected by the creditor itself (30/12/2026): `amount` is 0, only its commission is withheld. */
  direct: z.boolean().optional(),
  amount: cents,
  feeNet: cents,
  feeVat: cents.nullable(),
});
export type RemittanceLine = z.infer<typeof remittanceLine>;
export const remittanceLines = z.object({ creditorId: z.string(), lines: z.array(remittanceLine) });
/**
 * « Reprises » (lot S, question 297): a cheque declared unpaid after a remittance gave it. Taken back from the next
 * remittance of its creditor (`takenOn` null: still waiting); its commission, billed on `invoice`, is corrected by a credit
 * note (R6), prepared from here. `feeNet` and `feeVat`: what the invoice billed on this cheque.
 */
export const remittanceClawback = z.object({
  id: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  reference: z.string(),
  cheque: z.string().nullable(),
  bouncedOn: z.iso.date(),
  amount: cents,
  feeNet: cents,
  feeVat: cents,
  remittedOn: z.iso.date(),
  invoiceId: z.string().nullable(),
  invoice: z.string().nullable(),
  takenOn: z.iso.date().nullable(),
});
export type RemittanceClawback = z.infer<typeof remittanceClawback>;
export const remittanceClawbacks = z.object({ items: z.array(remittanceClawback) });
/** « Encaissement · Virement », « Encaissé par le créancier · Espèces »: a payment in the detail of a remittance. */
export const remittanceNature = (line: { kind: string; method: PaymentMethod | null; direct?: boolean | undefined }) =>
  line.kind === 'OPENING_FEE'
    ? 'Frais d’ouverture'
    : `${line.direct ? 'Encaissé par le créancier' : 'Encaissement'}${line.method ? ` · ${PAYMENT_METHOD_LABELS[line.method]}` : ''}`;
