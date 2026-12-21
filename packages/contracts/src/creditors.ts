import { companyRecord } from './companies';
import { z } from 'zod';
import { caseStatus } from './dashboard';
import { FRENCH_PHONE } from './communication';
import { isValidIban, isValidSiren } from './firm';
import { atMost, EMAIL_MAX, ID_MAX, NUMBER_MAX } from './limits';
import { cents, enteredAmount } from './money';

export const creditorListItem = z.object({
  id: z.string(),
  initials: z.string(),
  name: z.string(),
  sector: z.string(),
  siren: z.string(),
  debtors: z.number().int(),
  invoices: z.number().int(),
  outstanding: cents,
  recovered: cents,
  rate: z.number(),
  fee: z.string(),
  owner: z.string(),
  status: z.enum(['ACTIVE', 'RENEWAL']),
  statusLabel: z.string(),
});
export type CreditorListItem = z.infer<typeof creditorListItem>;

/** The figures of the header of the list (04/12/2026), on the creditors and the cases the person may read. */
export const creditorFigures = z.object({
  /** The year of « Recouvré en … », in Paris. */
  year: z.number().int(),
  /** Creditors listed whose mandate is in force today. */
  activeMandates: z.number().int(),
  /** Of all that was entrusted, the percentage that came back since the start; null when nothing was entrusted. */
  recoveryRate: z.number().int().nullable(),
  /** Mean amicable commission of the mandates in force, in basis points (8 % is 800); null without any. */
  meanFeeBp: z.number().int().nullable(),
});
export type CreditorFigures = z.infer<typeof creditorFigures>;

/**
 * The status of an invoice (demande de l'utilisateur du 17/12/2026), one per invoice of every debtor: set by the team from
 * the invoice line of the case page; the database sets « Facture réglée » once its principal is paid, « Échéancier »
 * while a plan of the case is active, « Promesse de paiement » when a call says the debtor promised. New: « À traiter ».
 */
export const invoiceState = z.enum([
  'TO_PROCESS',
  'IN_PROGRESS',
  'PARTIAL',
  'SETTLED',
  'PROMISE',
  'PLAN',
  'DUPLICATE_REQUEST',
  'DISPUTED',
  'CREDITED',
  'WRITTEN_OFF',
]);
export type InvoiceState = z.infer<typeof invoiceState>;
/** The words of the user, accents restored, in the order the user gave them. */
export const INVOICE_STATE_LABELS: Record<InvoiceState, string> = {
  TO_PROCESS: 'À traiter',
  IN_PROGRESS: 'En cours de traitement',
  PARTIAL: 'Partiellement réglée',
  SETTLED: 'Facture réglée',
  PROMISE: 'Promesse de paiement',
  PLAN: 'Échéancier',
  DUPLICATE_REQUEST: 'Demande de duplicata',
  DISPUTED: 'Contestée',
  CREDITED: 'Annulée par avoir',
  WRITTEN_OFF: 'Irrécouvrable',
};
/** An invoice no longer owed (21/12/2026): cancelled by its creditor, or closed without payment. */
export const isInvoiceClosed = (state: InvoiceState) => state === 'CREDITED' || state === 'WRITTEN_OFF';
/** The statuses an invoice can be given by hand, from what it is and what is left of its principal, in cents. */
export const invoiceStatesFor = (invoice: { state: InvoiceState; left: number; paid: number }): InvoiceState[] =>
  invoiceState.options.filter(
    (state) =>
      state === invoice.state ||
      // Written by the payments; back to it, for an invoice partly paid.
      ((state === 'PARTIAL' ? invoice.paid > 0 && (invoice.left > 0 || isInvoiceClosed(invoice.state)) : true) &&
        // Nothing is left to cancel nor to give up on an invoice paid.
        (isInvoiceClosed(state) ? invoice.left > 0 || isInvoiceClosed(invoice.state) : true)),
  );
/** « LGR-7KQ2MZ9P »: the reference Legarec gives every invoice (17/12/2026); never a case reference (LGR-AAAA-NNNNN). */
export const INVOICE_REFERENCE = /^LGR-[A-HJKMNP-Z2-9]{8}$/u;
/**
 * An invoice reference written in two blocks of four, `LGR-7KQ2-MZ9P`, easier to read out on the phone or to copy on a
 * transfer (21/12/2026); stored and compared without the middle hyphen. Any other text is given back as it is.
 */
export function invoiceReferenceText(reference: string): string {
  return INVOICE_REFERENCE.test(reference) ? `${reference.slice(0, 8)}-${reference.slice(8)}` : reference;
}
/** An invoice reference however it is typed: small letters, spaces, with or without hyphens (`lgr 7kq2 mz9p`). */
const LOOSE_INVOICE_REFERENCE = /(?<![\p{L}\p{N}])LGR[\s-]*([A-HJKMNP-Z2-9]{4})[\s-]*([A-HJKMNP-Z2-9]{4})(?![\p{L}\p{N}])/giu;
/** A text where each invoice reference, however typed, is written as stored (`LGR-7KQ2MZ9P`): for a search. */
export function withInvoiceReferences(text: string): string {
  return text.replace(LOOSE_INVOICE_REFERENCE, (_whole, first: string, second: string) => `LGR-${first}${second}`.toUpperCase());
}
const portfolioDebtor = z.object({
  id: z.string(),
  name: z.string(),
  reference: z.string(),
  /** « SIRET 512 334 871 00088 », « SIRET à compléter » or « Particulier »: shown under the name (06/12/2026). */
  identifier: z.string(),
  amount: cents,
  daysLate: z.number().int(),
  status: caseStatus,
  statusLabel: z.string(),
  invoices: z.array(
    z.object({ number: z.string(), reference: z.string(), externalRef: z.string(), due: z.iso.date(), total: cents, left: cents, state: invoiceState }),
  ),
});

// ---------------------------------------------------------------- Creditor and mandate (validated proposal 1)

const line = (max: number, error: string) => z.string().trim().min(1, { error }).max(max, atMost(max));
const optional = (max: number) => z.string().trim().max(max, atMost(max));
/** Basis points: 8 % is 800. */
const rate = z.number().int().min(0, { error: 'Entre 0 et 100 %.' }).max(10_000, { error: 'Entre 0 et 100 %.' });
export const PLAN_MONTHS = [3, 6, 12] as const;
export const mandateInterest = z.enum(['ECB_PLUS_TEN', 'CONTRACT', 'NONE']);
export const MANDATE_INTEREST_LABELS: Record<z.infer<typeof mandateInterest>, string> = {
  ECB_PLUS_TEN: 'Taux BCE majoré de 10 points',
  CONTRACT: 'Taux prévu au contrat du créancier',
  NONE: 'Aucun',
};
export const scenarioCode = z.enum(['BUSINESS', 'CONSUMER']);
export const SCENARIO_LABELS: Record<z.infer<typeof scenarioCode>, string> = {
  BUSINESS: 'Professionnels (B2B), standard',
  CONSUMER: 'Particuliers (B2C)',
};

export const creditorIdentity = z.object({
  legalName: line(150, 'Indiquez la raison sociale.'),
  name: line(150, 'Indiquez le nom affiché.'),
  /** Official title of the main activity (NAF rév. 2 or NAF 2025, up to 152 characters) taken from the Sirene register, or typed (18/12/2026). */
  sector: optional(200),
  vatNumber: z
    .string()
    .trim()
    .max(NUMBER_MAX, atMost(NUMBER_MAX))
    .refine((value) => value === '' || /^FR[A-Z\d]{2}\d{9}$/u.test(value.replace(/\s/gu, '').toUpperCase()), {
      error: 'Ce n° de TVA n’est pas valide (FR, 2 caractères, 9 chiffres).',
    }),
  address: line(300, 'Indiquez l’adresse.'),
  postalCode: z.string().regex(/^\d{5}$/u, { error: 'Le code postal comporte 5 chiffres.' }),
  city: line(120, 'Indiquez la ville.'),
  managerId: z.string().max(ID_MAX).nullable(),
  portalEnabled: z.boolean(),
});
export const creditorContact = z.object({
  name: line(120, 'Indiquez le nom.'),
  title: optional(120),
  email: z.email({ error: 'Adresse e-mail invalide, par exemple nom@entreprise.fr.' }).max(EMAIL_MAX, atMost(EMAIL_MAX)),
  phone: z
    .string()
    .trim()
    .max(30, atMost(30))
    .refine((value) => value === '' || FRENCH_PHONE.test(value), { error: 'Numéro français attendu, par exemple 06 12 34 56 78 ou +33 6 12 34 56 78.' }),
  isMain: z.boolean(),
});
export const creditorContacts = z
  .array(creditorContact)
  .min(1, { error: 'Ajoutez au moins un interlocuteur.' })
  .max(20)
  .refine((items) => items.filter((item) => item.isMain).length === 1, { error: 'Choisissez un interlocuteur principal.' });

const terms = z.object({
  amicableRateBp: rate,
  litigationRateBp: rate,
  openingFeeCents: enteredAmount.min(0, { error: 'Ce montant ne peut pas être négatif.' }),
  planMonthsWithoutConsent: z.union([z.literal(3), z.literal(6), z.literal(12)]),
  discountMaxBp: rate,
  litigationNeedsConsent: z.boolean(),
  deferSmallRemittances: z.boolean(),
  interestMode: mandateInterest,
  contractRateBp: rate.nullable(),
  fixedIndemnity: z.boolean(),
  reportingDay: z.number().int().min(1, { error: 'Un jour de 1 à 28.' }).max(28, { error: 'Un jour de 1 à 28.' }),
  scenario: scenarioCode,
  /** A scenario created by the firm (13/12/2026); null for the one of the catalogue that `scenario` names. */
  scenarioId: z.string().max(ID_MAX).nullish(),
});
const dated = terms.extend({
  startsOn: z.iso.date({ error: 'Indiquez la date d’effet.' }),
  endsOn: z.iso.date({ error: 'Cette date n’est pas valide.' }).nullable(),
});
type Dated = z.infer<typeof dated>;
const consistent = <T extends z.ZodType<Dated>>(schema: T) =>
  schema
    .refine((value) => (value.interestMode === 'CONTRACT') === (value.contractRateBp !== null), {
      path: ['contractRateBp'],
      error: 'Indiquez le taux du contrat.',
    })
    .refine((value) => value.endsOn === null || value.endsOn >= value.startsOn, { path: ['endsOn'], error: 'La fin doit suivre la date d’effet.' });
export const mandateForm = consistent(dated);
export type MandateForm = z.infer<typeof mandateForm>;

export const bankAccountForm = z.object({
  holder: line(150, 'Indiquez le titulaire.'),
  iban: z.string().max(50).refine(isValidIban, { error: 'Cet IBAN n’est pas valide.' }),
  bic: z
    .string()
    .max(NUMBER_MAX, atMost(NUMBER_MAX))
    .refine((value) => /^[A-Z]{6}[A-Z\d]{2}(?:[A-Z\d]{3})?$/u.test(value.replace(/\s/gu, '').toUpperCase()), {
      error: 'Ce BIC n’est pas valide (8 ou 11 caractères).',
    }),
});

const creditorSiren = z.string().max(NUMBER_MAX, atMost(NUMBER_MAX)).refine(isValidSiren, { error: 'Ce SIREN n’est pas valide (9 chiffres).' });
export const newCreditor = z.object({
  siren: creditorSiren,
  identity: creditorIdentity,
  contacts: creditorContacts,
  mandate: mandateForm,
});
export type NewCreditor = z.infer<typeof newCreditor>;
/** With the version that was read: refused when someone else has changed it since. */
export const creditorChanges = z.object({
  version: z.number().int().positive().max(1_000_000),
  /** Checked when it changes only: a file recorded before the check keeps its number as it is (06/12/2026). */
  siren: z.string().max(NUMBER_MAX, atMost(NUMBER_MAX)),
  identity: creditorIdentity,
  contacts: creditorContacts,
});
/** With the mandate it amends: refused when another one took its place. */
export const mandateAmendment = z.object({ amends: z.string().max(ID_MAX), mandate: mandateForm });
/** Recorded by itself, by the Director or by the manager on their behalf. With the account it replaces, null for the first one. */
export const bankAccountChange = z.object({ replaces: z.string().max(ID_MAX).nullable(), account: bankAccountForm });
/** By someone other than whoever typed it (question 142), at a number already known. Nothing is remitted before. */
export const bankAccountConfirmation = z.object({ confirmedWith: line(120, 'Indiquez avec qui.') });

const mandateVersion = dated.extend({ id: z.string(), state: z.enum(['CURRENT', 'TO_COME', 'ENDED']), hasContract: z.boolean() });
export type MandateVersion = z.infer<typeof mandateVersion>;
/** A creditor in an address (20/12/2026): its SIREN, unique among the creditors; its identifier without one. */
export const creditorPath = (item: { id: string; siren: string }) => item.siren.replace(/\D/gu, '') || item.id;
export const creditorDetail = creditorListItem.extend({
  mandateSince: z.iso.date(),
  ownerName: z.string(),
  totalDebtors: z.number().int(),
  portfolio: z.array(portfolioDebtor),
  payouts: z.array(z.object({ id: z.string(), date: z.iso.date(), collections: z.number().int(), gross: cents, fee: cents, net: cents })),
  nextPayout: z.object({ date: z.iso.date(), net: cents, gross: cents, fee: cents }),
  activity: z.array(z.object({ id: z.string(), who: z.string(), what: z.string(), when: z.string(), status: caseStatus.nullable() })),
  mandateTerms: z.array(z.object({ label: z.string(), value: z.string() })),
  /**
   * The mandate in force, as recorded (13/12/2026): the tab « Convention et contacts » groups its dates and terms, its
   * scenario of reminders included. The same for whoever reads the creditor; null without a mandate in force.
   */
  mandate: mandateVersion.nullable(),
  /** The day the next version of the mandate takes effect (an amendment, or a first mandate); null without one. */
  nextMandateOn: z.iso.date().nullable(),
  contact: z.object({ name: z.string(), title: z.string(), phone: z.string(), email: z.union([z.email(), z.literal('')]), portalEnabled: z.boolean() }),
  /** The creditor as the register of companies knew it at its last reading (19/12/2026), without its managers; null before. */
  company: companyRecord.nullable(),
});
export type CreditorDetail = z.infer<typeof creditorDetail>;
/**
 * Signed mandate agreement of a creditor (question 198), on its page: `shown` is what the creditor reads in its portal
 * (the latest file found clean); `latest` is a newer file not shown yet, waiting for the antivirus or refused by it.
 */
export const creditorAgreement = z.object({
  shown: z.object({ on: z.iso.date(), size: z.string() }).nullable(),
  latest: z.object({ on: z.iso.date(), status: z.enum(['PENDING', 'INFECTED', 'FAILED']) }).nullable(),
});
export type CreditorAgreement = z.infer<typeof creditorAgreement>;
/** What the screen « Créancier et mandat » needs to change one. */
export const creditorFile = z.object({
  id: z.string(),
  version: z.number().int(),
  siren: z.string(),
  /** As recorded: one that was created before this screen may lack some of it. */
  identity: z.object({
    legalName: z.string(),
    name: z.string(),
    sector: z.string(),
    vatNumber: z.string(),
    address: z.string(),
    postalCode: z.string(),
    city: z.string(),
    managerId: z.string().nullable(),
    portalEnabled: z.boolean(),
  }),
  contacts: z.array(creditorContact),
  mandates: z.array(mandateVersion),
  /** Open cases, which keep their terms whatever the amendment. */
  openCases: z.number().int(),
  updatedBy: z.string().nullable(),
  updatedAt: z.string(),
  bankAccess: z.enum(['EDIT', 'NONE']),
  bankAccount: z
    .object({
      id: z.string(),
      holder: z.string(),
      masked: z.string(),
      bic: z.string(),
      since: z.iso.date(),
      confirmed: z.object({ on: z.iso.date(), with: z.string() }).nullable(),
      /** Who typed it: never the one who confirms it. */
      enteredBy: z.string(),
      enteredByMe: z.boolean(),
    })
    .nullable(),
});
export type CreditorFile = z.infer<typeof creditorFile>;
export const creditorCreated = z.object({ id: z.string() });
export const revealedIban = z.object({ iban: z.string() });
/** Choices of the form. */
export const creditorChoices = z.object({
  managers: z.array(z.object({ id: z.string(), name: z.string() })),
  bankAccess: z.enum(['EDIT', 'NONE']),
  defaults: z.object({ amicableRateBp: rate }),
});
