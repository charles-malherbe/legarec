import { z } from 'zod';
import { atMost, EMAIL_MAX } from './limits';
import { enteredAmount, formatCents } from './money';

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
  /** « Envoyer un récapitulatif de l’échange par e-mail » (07/12/2026): from the colleague's OVH mailbox, after the confirmation. */
  sendRecap: z.boolean(),
  /** With `sendRecap`: the address of the case shown in the confirmation (the expected value); 422 without it. */
  recapRecipient: z.string().trim().min(1).max(EMAIL_MAX, atMost(EMAIL_MAX)).optional(),
});
export type CallQualification = z.infer<typeof callQualification>;
/** The outcomes of a call where somebody was spoken to: the only ones whose sheet may send its recap by e-mail. */
export const RECAP_OUTCOMES: readonly CallOutcome[] = ['PROMISE_TO_PAY', 'PAYMENT_PLAN', 'CALLBACK', 'DISPUTE', 'ALREADY_PAID'];
const FR_DATE = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const FR_EUROS = (cents: number) => formatCents(cents, { decimals: 'always' });
/**
 * The recap of a call by e-mail (question 383, texts to validate: the mock-up gives the label of the box only). What the
 * sheet says, in the words of the firm, never the notes nor the reference of a payment typed by the colleague; the payment
 * portal and how to sign in, as the payment link (question 265); never the access code, never a personal link.
 */
export function callRecapTexts(facts: {
  reference: string;
  creditor: string;
  /** The day of the call, `AAAA-MM-JJ` of Paris. */
  day: string;
  portalUrl: string;
  individual: boolean;
  sheet: Pick<CallQualification, 'outcome' | 'promise' | 'months' | 'dispute' | 'alreadyPaid'>;
}): { subject: string; paragraphs: string[] } {
  const { sheet } = facts;
  const noted: Record<string, string> = {
    PROMISE_TO_PAY: sheet.promise
      ? `vous vous êtes engagé à régler ${FR_EUROS(sheet.promise.amount)} le ${FR_DATE(sheet.promise.date)}, par ${sheet.promise.method === 'CHEQUE' ? 'chèque' : 'virement'}`
      : 'vous vous êtes engagé à régler votre dette',
    PAYMENT_PLAN: `vous avez demandé un échéancier${sheet.months ? ` en ${sheet.months} mensualités` : ''} ; nous revenons vers vous avec une proposition`,
    CALLBACK: 'vous avez souhaité être rappelé ; nous vous rappellerons comme convenu',
    DISPUTE: `vous contestez la créance${sheet.dispute && sheet.dispute.reason !== 'Autre motif' ? ` (motif : ${sheet.dispute.reason.charAt(0).toLowerCase()}${sheet.dispute.reason.slice(1)})` : ''} ; nous examinons votre contestation avec notre client`,
    ALREADY_PAID: `vous nous avez indiqué avoir déjà réglé${sheet.alreadyPaid ? ` (paiement du ${FR_DATE(sheet.alreadyPaid.paidOn)})` : ''} ; nous le vérifions et revenons vers vous si besoin`,
  };
  const identifier = facts.individual ? 'la référence de votre dossier' : 'votre SIREN';
  return {
    subject:
      sheet.outcome === 'PROMISE_TO_PAY'
        ? `Dossier ${facts.reference} : confirmation de votre promesse de paiement`
        : `Dossier ${facts.reference} : récapitulatif de notre échange du ${FR_DATE(facts.day)}`,
    paragraphs: [
      'Madame, Monsieur,',
      `Suite à notre échange téléphonique du ${FR_DATE(facts.day)} au sujet de votre dossier n° ${facts.reference} (${facts.creditor}), voici ce que nous avons noté : ${noted[sheet.outcome] ?? 'nous avons échangé au sujet de votre dossier'}.`,
      `Pour régler votre dossier, rendez-vous sur ${facts.portalUrl} et identifiez-vous avec ${identifier} et votre code de paiement. Vous y trouverez le montant dû, nos coordonnées bancaires pour un virement et l’adresse d’envoi d’un chèque.`,
      'Si ce récapitulatif ne correspond pas à notre échange, répondez simplement à ce message.',
    ],
  };
}
