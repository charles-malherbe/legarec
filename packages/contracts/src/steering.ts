import { z } from 'zod';
import { atMost, EMAIL_MAX, ID_MAX, NAME_MAX } from './limits';
import { cents } from './money';
import { role } from './roles';
import { isReservedAddress } from './settings';

export const notificationItem = z.object({
  id: z.string(),
  kind: z.enum(['PAYMENT', 'MESSAGE', 'REMINDER', 'LITIGATION', 'CREDITOR', 'SYSTEM']),
  unread: z.boolean(),
  day: z.enum(['TODAY', 'YESTERDAY', 'EARLIER']),
  time: z.string(),
  text: z.string(),
  meta: z.string(),
  href: z.string(),
  cta: z.string(),
});
export type NotificationItem = z.infer<typeof notificationItem>;

/** Monday, the 1st of the month, the 1st of a quarter: at 8:00 in Paris. */
export const reportFrequency = z.enum(['WEEKLY', 'MONTHLY', 'QUARTERLY']);
export const REPORT_FREQUENCY_LABELS: Record<z.infer<typeof reportFrequency>, string> = {
  WEEKLY: 'Chaque lundi à 8:00',
  MONTHLY: 'Le 1er du mois à 8:00',
  QUARTERLY: 'Le 1er du trimestre à 8:00',
};
const report = z.object({
  text: z.string(),
  kpis: z.array(z.object({ label: z.string(), value: z.string(), delta: z.string(), tone: z.enum(['good', 'bad', 'neutral']) })),
  bars: z.array(z.object({ label: z.string(), entrusted: cents, recovered: cents })),
});
export const reportsData = z.object({
  scope: z.enum(['GLOBAL', 'TEAM', 'PERSONAL']),
  periods: z.object({ month: report, quarter: report, year: report }),
  outcomes: z.array(z.object({ label: z.string(), percent: z.number(), tone: z.enum(['success', 'teal', 'warning', 'neutral', 'danger']) })),
  /** Null while nothing records a promise and what became of it (telephony, lot T). */
  promisesKept: z.number().nullable(),
  team: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cases: z.number().int(),
      /** Null while the telephony is not connected: an unknown number is not zero. */
      calls: z.number().int().nullable(),
      promises: z.number().int().nullable(),
      recovered: cents,
      rate: z.number(),
    }),
  ),
  /** For the Director and the manager: the reports that leave by e-mail, and whom they may be sent to. Empty for anyone else. */
  scheduled: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      meta: z.string(),
      active: z.boolean(),
      /** Absent in the mock-up's examples, which are not set from the screen. */
      frequency: reportFrequency.optional(),
      recipients: z.array(z.string()).optional(),
    }),
  ),
  /** Members of the team a scheduled report may be sent to; absent for whoever does not set them. */
  scheduledRecipients: z.array(z.object({ id: z.string(), name: z.string(), role: z.string() })).optional(),
});
/** What the list says of a scheduled report: when it leaves, to how many, in which form. */
export const scheduledReportMeta = (frequency: z.infer<typeof reportFrequency>, recipients: number) =>
  `${REPORT_FREQUENCY_LABELS[frequency]} · ${recipients.toLocaleString('fr-FR')} destinataire${recipients > 1 ? 's' : ''} · CSV par e-mail`;
export const SCHEDULED_TITLE_MAX = 80;
export const SCHEDULED_RECIPIENTS_MAX = 20;
/** A scheduled report as the Director or the manager sets it: members of the team only, never an outside address. */
export const scheduledReportBody = z.object({
  title: z
    .string()
    .trim()
    .min(1)
    .max(SCHEDULED_TITLE_MAX, atMost(SCHEDULED_TITLE_MAX))
    .regex(/^[^\r\n]*$/u),
  frequency: reportFrequency,
  recipients: z
    // Each one checked by the API against the active members of the team.
    .array(z.string().min(1).max(ID_MAX))
    .min(1)
    .max(SCHEDULED_RECIPIENTS_MAX, atMost(SCHEDULED_RECIPIENTS_MAX))
    .refine((items) => new Set(items).size === items.length),
});

export const presence = z.enum(['CALL', 'AVAILABLE', 'PAUSE', 'AWAY']);
export const agent = z.object({
  id: z.string(),
  name: z.string(),
  roleLabel: z.string(),
  scope: z.string(),
  presence,
  status: z.string(),
  calls: z.number().int(),
  goal: z.number().int(),
  reached: z.number().int(),
  promises: z.number().int(),
  promisedAmount: cents,
  cashed: cents,
  average: z.string(),
  book: z.string(),
  /** Share of their promises due in the last 30 days that were kept; null when none fell due. */
  kept: z.number().nullable(),
  login: z.string(),
  pause: z.string(),
  live: z.string().nullable(),
  hours: z.array(z.number().int()),
});
export type Agent = z.infer<typeof agent>;
export const teamCall = z.object({
  id: z.string(),
  time: z.string(),
  agentId: z.string(),
  agent: z.string(),
  caseId: z.string().nullable(),
  debtor: z.string(),
  creditor: z.string(),
  siret: z.string(),
  direction: z.enum(['OUT', 'IN']),
  duration: z.string(),
  result: z.string(),
  tone: z.enum(['success', 'info', 'neutral', 'violet', 'warning', 'danger']),
  recording: z.enum(['AVAILABLE', 'LIVE', 'NONE']),
});
export const teamData = z.object({
  agents: z.array(agent),
  calls: z.array(teamCall),
  callsTotal: z.number().int(),
  alerts: z.array(z.string()),
  /**
   * True once the telephony is connected. Absent or false: presence, calls, goals, promises and durations are unknown,
   * whatever their fields hold, and the screen shows none of them.
   */
  telephony: z.boolean().optional(),
  /** Figures of the whole team that the telephony alone gives; absent without it. */
  summary: z.object({ promisesKept: z.number(), averageDuration: z.string() }).optional(),
  /**
   * True when promises are read from what Legarec holds (lot U): the promises of payment written on the call sheets and the
   * payment plans asked for, by whoever obtained them. Shown with or without the telephony.
   */
  promises: z.boolean().optional(),
  /** Share of the promises of the team due in the last 30 days that were kept; null when none fell due. */
  promisesKept: z.number().int().min(0).max(100).nullable().optional(),
  /** The monthly goal of collections (Paramètres › Règles › Objectifs), in cents; null when it is left empty. */
  cashGoal: cents.nullable().optional(),
});
/** `all`, or one creditor; absent reads as `all`, anything else is refused: never the figures of all under the name of one. */
export const reportsQuery = z.object({ creditor: z.union([z.literal('all'), z.uuid()]).default('all') });
export const teamPeriod = z.enum(['day', 'week', 'month']);
/** Absent reads as the day; an unknown period is refused. */
export const teamQuery = z.object({ period: teamPeriod.default('day') });
export const member = z.object({
  id: z.string(),
  firstName: z.string(),
  lastName: z.string(),
  email: z.email(),
  role,
  extension: z.string().nullable(),
  status: z.enum(['ACTIVE', 'INVITED', 'DISABLED']),
  twoFactor: z.boolean(),
  cases: z.number().int(),
  lastSeen: z.string(),
  /** Creditor of a partner account; null for the staff. */
  creditor: z.string().nullable(),
  sessions: z.number().int(),
  twoFactorRequired: z.boolean(),
  /** Closed for fifteen minutes after five failures. */
  locked: z.boolean(),
  activity: z.array(z.object({ what: z.string(), when: z.string() })),
});
export type Member = z.infer<typeof member>;
export const membersData = z.object({
  members: z.array(member),
  canInvite: z.boolean(),
  canDisable: z.boolean(),
  canEditExtension: z.boolean(),
  canSupport: z.boolean(),
  creditors: z.array(z.object({ id: z.string(), name: z.string() })),
});

export const billingType = z.enum(['INVOICE', 'QUOTE', 'CONTRACT']);
export type BillingType = z.infer<typeof billingType>;
export const billingDocument = z.object({
  id: z.string(),
  type: billingType,
  number: z.string(),
  client: z.string(),
  idLine: z.string(),
  subject: z.string(),
  date: z.iso.date(),
  amount: cents.nullable(),
  duration: z.string().nullable(),
  status: z.string(),
  tone: z.enum(['success', 'marine', 'warning', 'danger', 'neutral']),
  /** An invoice typed by hand (question 298): its due day; null for a commission, settled by its remittance. */
  dueOn: z.iso.date().nullable().optional(),
  /** What is still due on it, with tax, credit notes taken off: the amount the settlement confirms. */
  left: cents.optional(),
  /** « Marquer réglée »: an invoice typed by hand, not settled, with something still due. */
  settleable: z.boolean().optional(),
});
/** A draft of invoice typed by hand: its author's alone, without a number (question 298). */
export const billingDraft = z.object({
  id: z.string(),
  templateId: z.string(),
  clientId: z.string(),
  client: z.string(),
  lines: z.array(z.object({ label: z.string(), quantity: z.number(), unitPrice: cents })),
  amount: cents,
  updatedAt: z.string(),
});
export type BillingDraft = z.infer<typeof billingDraft>;
/** POST /billing: the draft saved (no number), or the invoice issued with its number. */
export const billingSaved = z.object({ id: z.string(), number: z.string().nullable() });
/** Templates of invoice typed by hand; a commission is invoiced by its remittance only. */
export const MANUAL_INVOICE_TEMPLATES = ['frais', 'forfait'] as const;
/** « PDF » of an invoice or a credit note: the request, written by the worker and then read once ready. */
export const billingPdfAsked = z.object({ id: z.string() });
export const billingData = z.object({
  firm: z.object({ name: z.string(), address: z.string(), phone: z.string(), siren: z.string(), vat: z.string(), signer: z.string() }),
  clients: z.array(z.object({ id: z.string(), name: z.string(), legal: z.string(), siren: z.string(), address: z.string(), signer: z.string() })),
  documents: z.array(billingDocument),
  drafts: z.array(billingDraft).optional(),
  /** Provisional, for the types that have a series: drawn at the issuance only. */
  nextNumbers: z.partialRecord(billingType, z.string()),
  stats: z.array(z.object({ label: z.string(), value: z.string(), sub: z.string(), tone: z.enum(['default', 'danger', 'warning']).optional() })),
});
export type BillingData = z.infer<typeof billingData>;
export interface BillingLine {
  label: string;
  quantity: string;
  unitPrice: string;
}
/** Totals in cents; VAT is rounded on the document total. */
export function billingTotals(lines: { quantity: number; unitPrice: number }[], vatRate = 20) {
  const net = lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitPrice), 0);
  const vat = Math.round((net * vatRate) / 100);
  return { net, vat, gross: net + vat };
}
export const vatNumber = (siren: string) => {
  const digits = siren.replace(/\s/g, '');
  return `FR${String((12 + 3 * (Number(digits) % 97)) % 97).padStart(2, '0')} ${siren}`;
};

const person = { firstName: z.string().trim().min(1).max(NAME_MAX, atMost(NAME_MAX)), lastName: z.string().trim().min(1).max(NAME_MAX, atMost(NAME_MAX)) };
/** What may be corrected on an account: the names, and the address of a creditor's account (a staff address is its mailbox). */
export const memberChanges = z.object({ ...person, email: z.email().max(EMAIL_MAX, atMost(EMAIL_MAX)).toLowerCase() });
/** Staff accounts live on the firm's domain; a partner account belongs to one creditor. */
export const newMember = z.discriminatedUnion('role', [
  z.object({
    ...person,
    role: z.enum(['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER']),
    email: z
      .email()
      .max(EMAIL_MAX, atMost(EMAIL_MAX))
      .toLowerCase()
      // What a mailbox may be called.
      .regex(/^[a-z0-9](?:[a-z0-9.-]{0,30}[a-z0-9])?@legarec\.fr$/u)
      .refine((value) => !isReservedAddress(value.split('@')[0] ?? '')),
  }),
  z.object({ ...person, role: z.literal('CREDITOR'), email: z.email().max(EMAIL_MAX, atMost(EMAIL_MAX)), creditorId: z.string().min(1).max(ID_MAX) }),
]);
export const staffRole = z.enum(['CLAIMS_OFFICER', 'COLLECTION_MANAGER', 'DIRECTOR', 'DEVELOPER']);
