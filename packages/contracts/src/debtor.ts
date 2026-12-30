import { z } from 'zod';
import { paymentMethod } from './cases';
import { accessCode } from './debtorAccess';
import { isValidSiren } from './firm';
import { atMost, EMAIL_MAX, ID_MAX, NUMBER_MAX } from './limits';
import { AMOUNT_MAX, cents } from './money';

/** Debtors' portal (no account): an identifier and a four-letter access code. */
export const debtorIdentifier = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('SIREN'),
    value: z.string().max(NUMBER_MAX, atMost(NUMBER_MAX)).refine(isValidSiren, { error: 'Ce SIREN n’est pas valide (9 chiffres).' }),
  }),
  z.object({
    kind: z.literal('REFERENCE'),
    value: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^LGR-\d{4}-\d{5}$/u, { error: 'Saisissez la référence imprimée sur votre courrier, par exemple LGR-2026-00181.' }),
  }),
]);
export type DebtorIdentifier = z.infer<typeof debtorIdentifier>;
export const debtorAccess = z.object({ identifier: debtorIdentifier, code: accessCode, remember: z.boolean() });
export const debtorAccessError = z.discriminatedUnion('code', [
  z.object({ code: z.literal('INVALID'), attemptsLeft: z.number().int() }),
  z.object({ code: z.literal('LOCKED'), minutes: z.number().int() }),
  z.object({ code: z.literal('BLOCKED') }),
  z.object({ code: z.literal('TOO_MANY') }),
]);
export type DebtorAccessError = z.infer<typeof debtorAccessError>;
/** Opaque token of a letter, QR code or SMS: it pre-fills the identifier and never carries the code. */
export const debtorLink = z.object({ identifier: z.object({ kind: z.enum(['SIREN', 'REFERENCE']), value: z.string() }) });
/** Always the same answer, whether a case and a phone number exist or not. */
export const codeBySms = z.object({ requested: z.literal(true) });

const tone = z.enum(['neutral', 'info', 'success', 'warning', 'danger', 'violet']);
/** The channel of a code of signature (question 449). */
export const signatureChannel = z.enum(['SMS', 'EMAIL']);
export const debtorCaseSummary = z.object({
  id: z.string(),
  reference: z.string(),
  creditor: z.string(),
  balance: cents,
  statusLabel: z.string(),
  statusTone: tone,
});
export const debtorSession = z.object({ greeting: z.string(), debtor: z.string(), cases: z.array(debtorCaseSummary) });
export type DebtorSession = z.infer<typeof debtorSession>;

export const paymentInfo = z.object({
  beneficiary: z.string(),
  iban: z.string(),
  bic: z.string(),
  reference: z.string().nullable(),
  chequeOrder: z.string(),
  chequeAddress: z.string(),
});
export type PaymentInfo = z.infer<typeof paymentInfo>;
export const installmentStatus = z.enum(['PAID', 'DUE', 'UPCOMING', 'LATE']);
export const debtorCase = debtorCaseSummary.extend({
  debtor: z.string(),
  officer: z.string(),
  isIndividual: z.boolean(),
  principal: cents,
  interest: cents,
  indemnity: cents,
  paid: cents,
  /** `reference`: the Legarec reference of the invoice (17/12/2026), beside the number of the creditor. */
  invoices: z.array(z.object({ id: z.string(), number: z.string(), reference: z.string(), dueOn: z.string(), amount: cents })),
  payments: z.array(
    z.object({
      id: z.string(),
      amount: cents,
      date: z.string(),
      method: paymentMethod,
      receiptId: z.string().nullable(),
      /** The PDF of the receipt is written: it can be downloaded. */
      receiptFile: z.boolean(),
    }),
  ),
  next: z.object({ date: z.string(), amount: cents }).nullable(),
  lastMessage: z.object({ who: z.string(), when: z.string(), text: z.string() }).nullable(),
  unread: z.number().int(),
  plan: z
    .object({
      /** Null while it is proposed to the debtor, who accepts it in its space (question 76). */
      acceptedOn: z.string().nullable(),
      total: cents,
      method: z.enum(['TRANSFER', 'CHEQUE']),
      /** Fingerprint of its PDF, once written: the very file the debtor signs. */
      fingerprint: z.string().nullable(),
      /** « Signer l'échéancier » (question 449): when it was signed, to the second (ISO), and the name typed; null otherwise. */
      signedAt: z.string().nullable(),
      signer: z.string().nullable(),
      /** The signed PDF (the plan and its « Certificat de signature ») is written: it can be downloaded. */
      signedFile: z.boolean(),
      /** Where a code of signature may be sent, masked: one per channel, while the plan is proposed. */
      destinations: z.array(z.object({ channel: signatureChannel, destination: z.string() })),
      installments: z.array(z.object({ number: z.number().int(), dueOn: z.string(), amount: cents, status: installmentStatus })),
    })
    .nullable(),
  payment: paymentInfo,
  /** The service the debtor calls, as Paramètres du cabinet says it (11/12/2026). */
  contact: z.object({ phone: z.string(), hours: z.string() }),
});
export type DebtorCase = z.infer<typeof debtorCase>;
/** The former « Accepter cet échéancier »: its route answers 410 `GONE` since the signature (question 449). */
export const planAcceptance = z.object({
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
  total: z.number().int().min(1).max(2_000_000_000),
  months: z.number().int().min(1).max(60),
});
/** The text the debtor ticks before signing, and its version, kept with each signature (question 449). */
export const PLAN_CONSENT = { text: 'J’ai lu l’échéancier et j’accepte de le respecter.', version: '2026-12-12' } as const;
/** How long a code of signature holds, and how many wrong tries close it. */
export const PLAN_CODE_MINUTES = 10;
export const PLAN_CODE_TRIES = 10;
/** « Recevoir un code de signature »: by SMS or by e-mail, to a contact the case already knows. */
export const planSignatureCode = z.object({ channel: signatureChannel });
export const planSignatureCodeSent = z.object({ destination: z.string(), minutes: z.number().int() });
/** « Signer l'échéancier »: the code received, the name typed, and the plan as it was read (fingerprint, total, installments). */
export const planSignature = z.object({
  code: z.string().regex(/^\d{6}$/u, { error: 'Saisissez les 6 chiffres du code reçu.' }),
  signerName: z.string().trim().min(2, { error: 'Saisissez le nom et le prénom du signataire.' }).max(120, { error: '120 caractères au plus.' }),
  fingerprint: z.string().regex(/^[0-9a-f]{64}$/u),
  total: z.number().int().min(1).max(2_000_000_000),
  months: z.number().int().min(1).max(60),
});
export const debtorMessages = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      mine: z.boolean(),
      who: z.string(),
      when: z.string(),
      text: z.string(),
      attachments: z.array(z.object({ id: z.string(), name: z.string() })),
      receipt: z.string().nullable(),
    }),
  ),
});
export const ATTACHMENT_KINDS = {
  TRANSFER_PROOF: 'Justificatif de virement',
  CHEQUE_COPY: 'Copie de chèque',
  DISPUTE: 'Contestation',
  CERTIFICATE: 'Attestation',
  OTHER: 'Autre pièce',
} as const;
const attachments = z.array(z.object({ id: z.string().max(ID_MAX), name: z.string().max(200) })).max(20, { error: 'Vingt pièces au plus.' });
export const debtorMessage = z.object({
  text: z.string().trim().min(1, { error: 'Écrivez votre message.' }).max(5000),
  attachmentKind: z.enum(['TRANSFER_PROOF', 'CHEQUE_COPY', 'DISPUTE', 'CERTIFICATE', 'OTHER']),
  attachments,
});
export const DISPUTE_REASONS = [
  'La facture a déjà été payée',
  'Le montant est erroné',
  'La prestation n’est pas conforme',
  'Je ne suis pas concerné par cette dette',
  'Autre motif',
] as const;
/** Guided requests, each one sent as a structured message. */
export const debtorRequest = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('PLAN'), months: z.union([z.literal(2), z.literal(3), z.literal(6)]), note: z.string().trim().max(2000) }),
  z.object({
    kind: z.literal('DISPUTE'),
    reason: z.enum(DISPUTE_REASONS),
    text: z.string().trim().min(10, { error: 'Expliquez votre contestation en quelques mots.' }).max(5000),
    attachments,
  }),
  z.object({
    kind: z.literal('ALREADY_PAID'),
    paidOn: z.iso.date({ error: 'Saisissez la date du paiement.' }),
    amount: z
      .int({ error: 'Saisissez un montant, par exemple 1 250.00.' })
      .positive({ error: 'Saisissez un montant supérieur à zéro.' })
      .max(AMOUNT_MAX, { error: 'Ce montant dépasse 20 000 000 €.' }),
    method: z.enum(['TRANSFER', 'CHEQUE']),
    attachments,
  }),
  z.object({
    kind: z.literal('CALLBACK'),
    phone: z.string().regex(/^0[1-9](?:[\s.]?\d{2}){4}$/u, { error: 'Saisissez un numéro à 10 chiffres.' }),
    slot: z.enum(['MORNING', 'AFTERNOON']),
  }),
]);
export type DebtorRequest = z.infer<typeof debtorRequest>;
/** Limited access: instructions and messages, nothing about the debt. */
export const limitedMessage = z.object({
  name: z.string().trim().min(1, { error: 'Saisissez votre nom.' }).max(120, atMost(120)),
  email: z.union([z.literal(''), z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX))]),
  reference: z.string().trim().max(40),
  text: z.string().trim().min(1, { error: 'Écrivez votre message.' }).max(5000),
  attachments,
});
