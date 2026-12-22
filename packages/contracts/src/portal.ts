import { z } from 'zod';
import { isValidSiret } from './debtorAccess';
import { displaySettings, themeChoice } from './display';
import { MONTH_NAMES } from './format';
import { insolvencyKind, insolvencyNature } from './insolvency';
import { atMost, EMAIL_MAX } from './limits';
import { AMOUNT_MAX, cents } from './money';

/** Creditors' portal. Every answer of the API is already limited to the creditor of the session. */
export const partnerSession = z.object({
  userId: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.email(),
  creditor: z.object({ id: z.string(), name: z.string(), initials: z.string(), siren: z.string() }),
  officer: z.string(),
  /** Kept in the profile, as in the espace (DECISIONS.md, 28/11/2026), instead of on each device. */
  preferences: z.object({ theme: themeChoice, display: displaySettings, displayChosen: z.boolean() }),
});
export type PartnerSession = z.infer<typeof partnerSession>;
/** What the creditors' portal saves of its display. */
export const partnerPreferences = z.object({ theme: themeChoice, display: displaySettings });

export const portalStatus = z.enum(['NEW', 'REMINDING', 'PLAN', 'ON_HOLD', 'LITIGATION', 'SETTLED', 'LOST']);
export type PortalStatus = z.infer<typeof portalStatus>;
export const PORTAL_STATUS_LABELS: Record<PortalStatus, string> = {
  NEW: 'Nouveau',
  REMINDING: 'En relance',
  PLAN: 'Échéancier',
  ON_HOLD: 'Suspendu',
  LITIGATION: 'Contentieux',
  SETTLED: 'Soldé',
  LOST: 'Irrécouvrable',
};
export const planApproval = z.object({
  id: z.string(),
  caseId: z.string(),
  debtor: z.string(),
  reference: z.string(),
  months: z.number().int(),
  installment: cents,
  total: cents,
  firstOn: z.string(),
  reason: z.string(),
  status: z.enum(['PENDING', 'ACCEPTED', 'REFUSED']),
});
export type PlanApproval = z.infer<typeof planApproval>;
export const portalDashboard = z.object({
  /** `percent`: a rate, also drawn as a gauge beside its figure (13/12/2026). */
  kpis: z.array(z.object({ label: z.string(), value: z.string(), hint: z.string(), percent: z.number().int().min(0).optional() })),
  statuses: z.array(z.object({ status: portalStatus, count: z.number().int() })),
  months: z.array(z.object({ label: z.string(), amount: cents })),
  activity: z.array(z.object({ id: z.string(), who: z.string(), what: z.string(), when: z.string(), tone: z.enum(['success', 'warning', 'danger', 'info']) })),
  approvals: z.array(planApproval),
});
export const portalCase = z.object({
  id: z.string(),
  status: portalStatus,
  debtor: z.string(),
  externalReference: z.string(),
  reference: z.string(),
  invoices: z.string(),
  entrusted: cents,
  recovered: cents,
  last: z.string(),
  /** `note`: the text of a note the firm wrote for the creditor (21/12/2026); absent from every other step. */
  steps: z.array(z.object({ title: z.string(), date: z.string(), note: z.string().optional() })),
  /**
   * A collective procedure of the debtor published at the BODACC, told to this open case and not lifted (question 346): the
   * latest notice, and the day the claim is declared before after the latest opening among them (null without one).
   */
  insolvency: z
    .object({
      kind: insolvencyKind,
      nature: insolvencyNature,
      judgedOn: z.iso.date().nullable(),
      publishedOn: z.iso.date(),
      claimDeadline: z.iso.date().nullable(),
    })
    .nullable(),
  /**
   * The payment plan its debtor signed online (questions 449 and 450): when, by whom, and the signed PDF once the worker
   * wrote it and shared it with the creditor (null until then). Neither the network address, nor the browser, nor where the
   * code went: those stay in the PDF and with the team.
   */
  signedPlan: z
    .object({
      signedAt: z.iso.datetime({ offset: true }),
      signer: z.string(),
      document: z.string().nullable(),
    })
    .nullable(),
  /**
   * The payment plan of the case as the creditor follows it (17/12/2026): its state and its installments, paid, to come or
   * unpaid, read only. Null without a plan the creditor is shown (in agreement, proposed, running, in default or paid).
   */
  plan: z
    .object({
      state: z.enum(['WAITING_CREDITOR', 'WAITING_DEBTOR', 'ON_TRACK', 'DEFAULT', 'DONE']),
      total: cents,
      method: z.enum(['CHEQUE', 'TRANSFER']),
      installments: z.array(z.object({ number: z.number().int(), date: z.iso.date(), amount: cents, state: z.enum(['PAID', 'MISSED', 'UPCOMING']) })),
    })
    .nullable(),
});
export type PortalCase = z.infer<typeof portalCase>;
/** The words of the creditor's space for the state of a plan (17/12/2026). */
export const PORTAL_PLAN_STATE_LABELS: Record<NonNullable<PortalCase['plan']>['state'], string> = {
  WAITING_CREDITOR: 'En attente de votre accord',
  WAITING_DEBTOR: 'En attente de signature du débiteur',
  ON_TRACK: 'À jour',
  DEFAULT: 'En défaut',
  DONE: 'Terminé',
};
export const portalCases = z.object({ items: z.array(portalCase), counts: z.record(z.string(), z.number().int()) });

/** A case keeps 20 contacts at most: the first address or number, and 19 others of each kind. */
export const OTHER_CONTACTS_MAX = 19;
const french = (message: string, max: number) => z.string().trim().min(1, { error: message }).max(max, atMost(max));
const claimInvoice = z
  .object({
    number: french('Saisissez le numéro de facture.', 60),
    issuedOn: z.iso.date({ error: 'Saisissez une date.' }),
    dueOn: z.iso.date({ error: 'Saisissez une date.' }),
    amount: z
      .int({ error: 'Saisissez un montant, par exemple 1 250.00.' })
      .positive({ error: 'Saisissez un montant supérieur à zéro.' })
      .max(AMOUNT_MAX, { error: 'Ce montant dépasse 20 000 000 €.' }),
  })
  .refine((value) => value.issuedOn <= value.dueOn, { path: ['dueOn'], error: 'L’échéance doit suivre l’émission.' });
export const newClaim = z
  .object({
    debtor: french('Saisissez le nom ou la raison sociale.', 150),
    siret: z.string().trim().max(20),
    email: z.union([z.literal(''), z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX))]),
    phone: z.string().trim().max(30, atMost(30)),
    address: french('Saisissez l’adresse du débiteur.', 300),
    invoices: z.array(claimInvoice).min(1).max(50),
    /** The other addresses and numbers of the debtor (an import reads them all): opened as contacts besides the first. */
    otherEmails: z
      .array(z.email({ error: 'Saisissez une adresse e-mail valide.' }).max(EMAIL_MAX, atMost(EMAIL_MAX)))
      .max(OTHER_CONTACTS_MAX, { error: `${OTHER_CONTACTS_MAX + 1} adresses e-mail au plus par débiteur.` })
      .default([]),
    otherPhones: z
      .array(z.string().trim().min(1).max(30, atMost(30)))
      .max(OTHER_CONTACTS_MAX, { error: `${OTHER_CONTACTS_MAX + 1} numéros au plus par débiteur.` })
      .default([]),
  })
  .refine((value) => value.siret === '' || isValidSiret(value.siret), { path: ['siret'], error: 'Ce SIRET n’est pas valide (14 chiffres).' })
  .refine((value) => new Set(value.invoices.map((item) => item.number)).size === value.invoices.length, {
    path: ['invoices', 0, 'number'],
    error: 'Le même numéro de facture est saisi deux fois.',
  });
export const uploadedFile = z.object({ id: z.string() });
/** Line by line report built by the API: nothing is created before the confirmation. */
/** The columns of the model of the import (`modele-import-factures.csv`), in its order. */
export const IMPORT_COLUMNS = [
  'debiteur',
  'siret',
  'email',
  'telephone',
  'adresse',
  'code_postal',
  'ville',
  'numero_facture',
  'date_emission',
  'date_echeance',
  'montant_ttc',
] as const;
export type ImportColumn = (typeof IMPORT_COLUMNS)[number];
/** Added on 22/12/2026: a file of the model before, its whole address in « adresse », is read as it was. */
export const ADDED_IMPORT_COLUMNS: ReadonlySet<ImportColumn> = new Set<ImportColumn>(['code_postal', 'ville']);
export const importReport = z.object({
  id: z.string(),
  lines: z.number().int(),
  valid: z.number().int(),
  total: cents,
  /** Addresses and numbers read besides the first of each debtor. */
  contacts: z.number().int().default(0),
  errors: z.array(z.object({ line: z.number().int(), message: z.string() })),
  /**
   * The Director's import whose columns are not those of the model (06/12/2026): the columns of the file, those of the
   * model it lacks, and whether the assistant may propose which is which.
   */
  headers: z.array(z.string()).optional(),
  missing: z.array(z.enum(IMPORT_COLUMNS)).optional(),
  aiColumns: z.boolean().optional(),
});
export type ImportReport = z.infer<typeof importReport>;
export const importDone = z.object({ created: z.number().int(), pending: z.number().int() });
/** For each column of the model, the column of the file chosen by the Director, or none. */
export const importColumns = z.object({
  columns: z.object(
    Object.fromEntries(IMPORT_COLUMNS.map((column) => [column, z.string().trim().min(1).max(200).nullable()])) as Record<
      ImportColumn,
      z.ZodNullable<z.ZodString>
    >,
  ),
});
/** The last proposal of the assistant for the columns of an import, once the worker has written it. */
export const importAiColumns = z.object({
  proposal: z
    .object({
      id: z.string(),
      at: z.iso.datetime({ offset: true }),
      outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']),
      decision: z.enum(['PENDING', 'ACCEPTED', 'MODIFIED', 'IGNORED', 'REPORTED']),
      columns: z.record(z.enum(IMPORT_COLUMNS), z.string().nullable()).nullable(),
    })
    .nullable(),
});
/** The Director's confirmation of an import: the number of invoices shown, so that what opens is what was read. */
export const importOpening = z.object({ expected: z.number().int().min(0).max(5000) });

export const portalPayouts = z.object({
  rateLabel: z.string(),
  /** The commission of the creditor's mandate, in % before VAT (8, 7,5), when it is known. */
  rate: z.number().nullable(),
  next: z.object({ date: z.string(), net: cents, collected: cents, fee: cents }),
  year: z.object({ paid: cents, recovered: cents, fees: cents }),
  items: z.array(z.object({ id: z.string(), date: z.string(), on: z.iso.date(), count: z.number().int(), collected: cents, fee: cents, net: cents })),
});
/**
 * « Factures et avoirs » of the portal (lot S): the invoices of the commission and the credit notes the firm addressed to
 * this creditor, the latest first; each one in PDF, written by the worker as in Facturation.
 */
export const portalBilling = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['INVOICE', 'CREDIT_NOTE']),
      number: z.string(),
      issuedOn: z.iso.date(),
      net: cents,
      vat: cents,
      gross: cents,
      /** The invoice a credit note corrects. */
      corrects: z.string().nullable(),
    }),
  ),
});
export type PortalBilling = z.infer<typeof portalBilling>;
/** Longest period of a statement: a year, a leap day included. */
export const STATEMENT_MAX_DAYS = 366;
const withinAYear = ({ from, to }: { from: string; to: string }) => from <= to && (Date.parse(to) - Date.parse(from)) / 86_400_000 < STATEMENT_MAX_DAYS;
const yearRule = { path: ['to'], error: 'La période va d’un jour à un an.' };
/** A statement of the creditor: its cases, payments and remittances between two days, both included. */
export const portalStatementQuery = z.object({ from: z.iso.date(), to: z.iso.date() }).refine(withinAYear, yearRule);
/**
 * The PDF of the portal: a period, and, for « Relevé de reversement », the remittance whose lines it prints first (lot P).
 */
export const portalStatementPdfBody = z
  .object({ from: z.iso.date(), to: z.iso.date(), remittanceId: z.string().min(1).max(64).optional() })
  .refine(withinAYear, yearRule);
/** « Relevé » in PDF asked by the team for a creditor: the same period as the portal's; with a batch, its remittance in it. */
export const staffStatementBody = z
  .object({ creditorId: z.string().min(1).max(64), from: z.iso.date(), to: z.iso.date(), batchId: z.string().min(1).max(64).optional() })
  .refine(withinAYear, yearRule);
/** A PDF asked: written by the worker, then read once ready. */
export const statementPdfAsked = z.object({ id: z.string() });
/** The days of the statement of a remittance: from the day after the one before it (a month before for the first) to its own. */
export function statementPeriod(items: readonly { on: string }[], index: number): { from: string; to: string } {
  const to = items[index]!.on;
  const before = items[index + 1]?.on;
  const day = (value: string, days: number) => new Date(Date.parse(`${value}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  if (before && before < to) return { from: day(before, 1), to };
  const at = new Date(`${to}T12:00:00Z`);
  at.setUTCMonth(at.getUTCMonth() - 1);
  return { from: day(at.toISOString().slice(0, 10), 1), to };
}
/**
 * « Rapports mensuels » of the portal (lot P): the statement of each calendar month, the last twelve, available on the
 * reporting day of the mandate in force (« Reporting : mensuel, le 5 ») of the month after; at once without a mandate.
 */
export const portalReports = z.object({
  /** The reporting day of the mandate in force; null without one. */
  day: z.number().int().min(1).max(31).nullable(),
  items: z.array(
    z.object({
      month: z.string().regex(/^\d{4}-\d{2}$/u),
      name: z.string(),
      from: z.iso.date(),
      to: z.iso.date(),
      availableOn: z.iso.date(),
      available: z.boolean(),
    }),
  ),
});
export type PortalReports = z.infer<typeof portalReports>;
/** « Rapport mensuel – novembre 2026 » when the period is one whole calendar month, else null. */
export function monthlyReportName(from: string, to: string): string | null {
  if (!/^\d{4}-\d{2}-01$/u.test(from) || to.slice(0, 7) !== from.slice(0, 7)) return null;
  const year = Number(from.slice(0, 4));
  const month = Number(from.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (Number(to.slice(8, 10)) !== last) return null;
  return `Rapport mensuel – ${MONTH_NAMES[month - 1]} ${year}`;
}
/**
 * The months of the reports on a day (Paris): the last twelve whole months, none before `since` (the first mandate), each
 * available on `day` of the month after (the last day of a shorter month), or on its first day without a reporting day.
 */
export function monthlyReports(today: string, day: number | null, since: string | null): PortalReports['items'] {
  const items: PortalReports['items'] = [];
  const pad = (value: number) => String(value).padStart(2, '0');
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let index = 0; index < 12; index += 1) {
    // The month after the one reported: the month when it becomes available.
    const availableYear = year;
    const availableMonth = month;
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
    const from = `${year}-${pad(month)}-01`;
    const to = `${year}-${pad(month)}-${pad(new Date(Date.UTC(year, month, 0)).getUTCDate())}`;
    if (since && to < since) break;
    const length = new Date(Date.UTC(availableYear, availableMonth, 0)).getUTCDate();
    const availableOn = `${availableYear}-${pad(availableMonth)}-${pad(Math.min(day ?? 1, length))}`;
    items.push({ month: `${year}-${pad(month)}`, name: monthlyReportName(from, to)!, from, to, availableOn, available: availableOn <= today });
  }
  return items;
}
/** « Convention de mandat signée » (question 198): the latest one the firm put, once found clean; null before. */
export const portalAgreement = z.object({ agreement: z.object({ on: z.iso.date(), size: z.string() }).nullable() });
export type PortalAgreement = z.infer<typeof portalAgreement>;
export const portalDocuments = z.object({
  items: z.array(z.object({ id: z.string(), name: z.string(), meta: z.string(), extension: z.string(), available: z.boolean() })),
});
