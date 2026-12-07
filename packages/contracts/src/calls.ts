import { z } from 'zod';
import { atMost } from './limits';
import { enteredAmount } from './money';

export const callOutcome = z.enum(['PROMISE_TO_PAY', 'PAYMENT_PLAN', 'CALLBACK', 'DISPUTE', 'ALREADY_PAID', 'ABSENT', 'NO_ANSWER', 'WRONG_NUMBER']);
export type CallOutcome = z.infer<typeof callOutcome>;

/** Codes expected by 3CX, kept as in the mockup. */
export const TCX_CODES: Record<CallOutcome, string> = {
  PROMISE_TO_PAY: 'PROMESSE',
  PAYMENT_PLAN: 'ECHEANCIER',
  CALLBACK: 'RAPPEL',
  DISPUTE: 'LITIGE',
  ALREADY_PAID: 'DEJA_PAYE',
  ABSENT: 'ABSENT',
  NO_ANSWER: 'NON_REPONSE',
  WRONG_NUMBER: 'FAUX_NUMERO',
};

/**
 * Reasons of a contestation offered by the call sheet, in its order: the only words a dispute writes in the history
 * of the case. The API refuses any other.
 */
export const CALL_DISPUTE_REASONS = [
  'Marchandise ou prestation non conforme',
  'Montant erroné',
  'Facture non reçue',
  'Avoir en attente',
  'Autre motif',
] as const;
export type CallDisputeReason = (typeof CALL_DISPUTE_REASONS)[number];
/**
 * The request « Demander l'avis du créancier » of the sheet of a dispute (07/12/2026), as the creditor reads it in
 * « Demandes », under « Autre demande »: the reason of the list, nothing of the notes of the call.
 */
export const callDisputeRequest = (reason: CallDisputeReason) =>
  `Le débiteur a contesté la créance lors de notre appel${reason === 'Autre motif' ? '' : ` (motif : ${reason.charAt(0).toLowerCase()}${reason.slice(1)})`}. Pouvez-vous nous donner votre avis, avec les pièces utiles ?`;

/** Qualification sheet sent at the end of a call. */
export const callQualification = z.object({
  outcome: callOutcome,
  tcxCode: z.string().max(40),
  interlocutor: z.string().max(120, atMost(120)),
  notes: z.string().max(5000, atMost(5000)),
  promise: z
    .object({
      amount: enteredAmount.positive(),
      date: z.iso.date(),
      method: z.enum(['TRANSFER', 'CHEQUE']),
      invoices: z.array(z.string().max(60)).min(1).max(100),
    })
    .nullable(),
  alreadyPaid: z.object({ paidOn: z.iso.date(), reference: z.string().min(1).max(100, atMost(100)) }).nullable(),
  dispute: z
    .object({
      reason: z.enum(CALL_DISPUTE_REASONS),
      suspendReminders: z.boolean(),
      /** « Demander l'avis du créancier dans son espace » (07/12/2026): a request in « Demandes », as from the case. */
      askCreditor: z.boolean(),
      /** With `askCreditor`: the accounts of the creditor's space told, as the confirmation said; another number since, 409 `CHANGED`. */
      accounts: z.number().int().min(1).max(1000).optional(),
    })
    .refine((value) => !value.askCreditor || value.accounts !== undefined, { path: ['accounts'], error: 'Le nombre de comptes avertis manque.' })
    .nullable(),
  absent: z.object({ voicemail: z.boolean(), smsLink: z.boolean() }).nullable(),
  months: z.number().int().min(1).max(60).nullable(),
  recall: z.enum(['1h', 'tomorrow', 'friday', 'custom']).nullable(),
  announced: z.boolean(),
  sendRecap: z.boolean(),
});
export type CallQualification = z.infer<typeof callQualification>;
