import { z } from 'zod';
import { daysLater, monthText } from './format';
import { atMost, EMAIL_MAX, ID_MAX, NAME_MAX } from './limits';
import { cents } from './money';
import { role } from './roles';
import { staffLogin } from './auth';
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
  kpis: z.array(
    z.object({
      label: z.string(),
      value: z.string(),
      delta: z.string(),
      tone: z.enum(['good', 'bad', 'neutral']),
      /** The exact amount when the figure is one, for the PDF (« 1 250.00 € »); the screen shows `value`, without cents. */
      cents: cents.optional(),
      /** The figure when it is a share, 0 to 100: drawn as a bar under it (22/12/2026). */
      percent: z.number().optional(),
      /** Against the previous period stopped at the same day (22/12/2026); absent when that one had nothing. */
      change: z.object({ percent: z.number(), versus: z.string() }).optional(),
    }),
  ),
  bars: z.array(z.object({ label: z.string(), entrusted: cents, recovered: cents })),
});
/** « +12,4 % vs novembre »: the change of a key figure, the same on the screen and in the PDF. */
export const kpiChangeText = ({ percent, versus }: { percent: number; versus: string }) =>
  `${percent > 0 ? '+' : ''}${percent.toLocaleString('fr-FR', { maximumFractionDigits: 1 })}\u00a0% vs ${versus}`;
/** What a colleague did over one period (« Performance des collaborateurs », 11/12/2026). */
const teamFigures = z.object({
  /** Call sheets they saved. */
  calls: z.number().int(),
  /** Promises they obtained (call sheets and payment plans, as « Équipe »), and their amount. */
  promises: z.number().int(),
  promisedAmount: cents,
  /** Reminders sent, then payments received, on the cases they hold today. */
  reminders: z.number().int(),
  recovered: cents,
});
export type TeamFigures = z.infer<typeof teamFigures>;
const perPeriod = <T extends z.ZodType>(shape: T) => z.object({ month: shape, quarter: shape, year: shape });
export const reportsData = z.object({
  scope: z.enum(['GLOBAL', 'TEAM', 'PERSONAL']),
  periods: z.object({ month: report, quarter: report, year: report }),
  outcomes: z.array(z.object({ label: z.string(), percent: z.number(), tone: z.enum(['success', 'teal', 'warning', 'neutral', 'danger']) })),
  /** Share of the team's promises due in the last 30 days that were kept; null when none fell due. */
  promisesKept: z.number().nullable(),
  team: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      cases: z.number().int(),
      /** Planned in the agenda over the last 30 days and not done, on their cases. */
      overdueReminders: z.number().int(),
      /** Share of their promises due in the last 30 days that were kept; null when none fell due. */
      kept: z.number().nullable(),
      /** Recovered out of entrusted on the cases they hold, whatever the period. */
      rate: z.number(),
      periods: perPeriod(teamFigures),
    }),
  ),
  /** Received on the cases nobody holds: with the lines of the team, it makes the « Recouvré » of the period. */
  unassigned: perPeriod(cents),
  /** The monthly goal of collections of the firm, for the Director and the manager, all creditors together; absent when empty. */
  monthlyGoal: cents.optional(),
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
      /** Its template of the reports (17/12/2026); null for the standard report. */
      template: z.string().nullable().optional(),
    }),
  ),
  /** Members of the team a scheduled report may be sent to; absent for whoever does not set them. */
  scheduledRecipients: z.array(z.object({ id: z.string(), name: z.string(), role: z.string() })).optional(),
});
/** What the list says of a scheduled report: when it leaves, to how many, in which form. */
export const scheduledReportMeta = (frequency: z.infer<typeof reportFrequency>, recipients: number) =>
  `${REPORT_FREQUENCY_LABELS[frequency]} · ${recipients.toLocaleString('fr-FR')} destinataire${recipients > 1 ? 's' : ''} · PDF et CSV par e-mail`;
export const SCHEDULED_TITLE_MAX = 80;
export const SCHEDULED_RECIPIENTS_MAX = 20;
/** A scheduled report as the Director or the manager sets it: members of the team only, never an outside address. */
/**
 * « Commentaire de la période » of Rapports (06/12/2026): a few sentences on the figures, proposed by the assistant and
 * applied or ignored by whoever asked; applied, it goes into their PDF of the same period. `available`: the AI is set on
 * the server and « Commentaire des rapports » is on; otherwise the screen offers nothing. `attempts`: today's tries for
 * this creditor and this period, which the screen watches after asking.
 */
export const reportComment = z.object({
  available: z.boolean(),
  attempts: z.number().int().nonnegative(),
  last: z
    .object({
      id: z.string(),
      outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']),
      paragraphs: z.array(z.string()),
      decision: z.enum(['PENDING', 'ACCEPTED', 'IGNORED']),
      /** « 06/12/2026 à 14:05 ». */
      made: z.string(),
    })
    .nullable(),
});
export const reportCommentQuery = z.object({
  creditor: z.union([z.literal('all'), z.uuid()]).default('all'),
  period: z.enum(['month', 'quarter', 'year']).default('month'),
});
/** Appliquer, Ignorer, or Annuler (back to pending). */
export const reportCommentDecision = z.object({ decision: z.enum(['ACCEPTED', 'IGNORED', 'PENDING']) });
/**
 * « Rapport rédigé au créancier » (question 313, 07/12/2026): the four written parts of one month, pre-written by the
 * assistant on request, read and sent by the Director; sent, they go into the monthly report of the creditor's space.
 */
export const CREDITOR_REPORT_TEXT_MAX = 2000;
export const CREDITOR_REPORT_PARTS = {
  synthesis: 'Synthèse',
  actions: 'Actions menées',
  attention: 'Points d’attention',
  recommendations: 'Recommandations et prochaines étapes',
} as const;
const reportText = z.string().max(CREDITOR_REPORT_TEXT_MAX, atMost(CREDITOR_REPORT_TEXT_MAX));
export const creditorReportParts = z.object({ synthesis: reportText, actions: reportText, attention: reportText, recommendations: reportText });
/** A creditor and an ended month, `2026-11`. */
export const creditorReportQuery = z.object({ creditor: z.string().min(1).max(ID_MAX), month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/u) });
export const creditorReportDraft = creditorReportQuery.extend(creditorReportParts.shape);
/** The text confirmed: refused (409) if it changed since. */
export const creditorReportSend = creditorReportQuery.extend({ version: z.number().int().positive().max(1_000_000) });
export const creditorReport = z.object({
  /** The assistant may be asked: set on the server and « Rapport rédigé au créancier » on in Paramètres › Assistant IA. */
  available: z.boolean(),
  status: z.enum(['DRAFT', 'SENT']),
  /** 0 while nothing is saved. */
  version: z.number().int().nonnegative(),
  parts: creditorReportParts,
  /** « 05/12/2026 à 14:05 », once sent. */
  sent: z.string().nullable(),
  /** One's own proposals for this report, which the screen watches after asking. */
  attempts: z.number().int().nonnegative(),
  last: z
    .object({
      id: z.string(),
      outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']),
      parts: creditorReportParts.nullable(),
      decision: z.enum(['PENDING', 'ACCEPTED', 'IGNORED']),
      made: z.string(),
    })
    .nullable(),
});
/** « Générer le PDF » of Rapports (question 272): the period and the creditor of the screen, or all of them. */
export const reportPdfBody = z.object({ creditor: z.string().min(1).max(64), period: z.enum(['month', 'quarter', 'year']) });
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
  /** A template of the reports (17/12/2026), or the standard report (null or absent). */
  template: z.string().min(1).max(ID_MAX).nullable().optional(),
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
  /** Its transcription is kept (question 396): « Lire la transcription » beside « Écouter ». */
  transcript: z.boolean().optional(),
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
  /** « prénom.nom », to sign in to the espace (19/12/2026); null for a creditor. */
  login: z.string().nullable(),
  role,
  extension: z.string().nullable(),
  /** « 06 12 34 56 78 »: told to the Directors and the Responsable du recouvrement only (11/12/2026). */
  personalMobile: z.string().nullable().optional(),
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
  /**
   * Never signed in, never the author of a line of the journal, no mailbox (10/12/2026): « Supprimer » deletes it for
   * good; otherwise it disables then anonymizes it. Told only to whoever may remove it.
   */
  neverUsed: z.boolean(),
});
export type Member = z.infer<typeof member>;
/** What « Supprimer » did to an account. */
export const memberRemoval = z.object({ outcome: z.enum(['DELETED', 'ANONYMIZED']) });
/** An invitation link handed over in person: shown once, never kept by the API (only its digest). */
export const handedInvitation = z.object({ url: z.string(), expiresAt: z.string() });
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
  /** The day it was settled, by a remittance or by hand; null when it is not. */
  settledOn: z.iso.date().nullable().optional(),
  /** What is still due on it, with tax, credit notes taken off: the amount the settlement confirms. */
  left: cents.optional(),
  /** « Marquer réglée »: an invoice typed by hand, not settled, with something still due. */
  settleable: z.boolean().optional(),
  /** A quote: valid until that day (30 days after its issuance). */
  validUntil: z.iso.date().nullable().optional(),
  /** The answer of the client may still be noted (question 299): a quote neither accepted nor refused, a contract not signed. */
  decidable: z.boolean().optional(),
  /** A quote to a prospect (question 300): no contact to send it to, its PDF only. */
  toProspect: z.boolean().optional(),
});
/** A draft of invoice, quote or contract: its author's alone, without a number (questions 298 and 299). */
export const billingDraft = z.object({
  id: z.string(),
  /** INVOICE when absent. */
  type: billingType.optional(),
  templateId: z.string(),
  /** Null for a quote to a prospect. */
  clientId: z.string().nullable(),
  client: z.string(),
  prospect: z.object({ name: z.string(), address: z.string(), siren: z.string().nullable(), signer: z.string() }).nullable().optional(),
  lines: z.array(z.object({ label: z.string(), quantity: z.number(), unitPrice: cents })),
  terms: z.array(z.object({ id: z.string(), label: z.string(), value: z.string() })).optional(),
  amount: cents.nullable(),
  updatedAt: z.string(),
});
export type BillingDraft = z.infer<typeof billingDraft>;
/** POST /billing: the draft saved (no number), or the invoice issued with its number. */
export const billingSaved = z.object({ id: z.string(), number: z.string().nullable() });
/** Models an invoice typed by hand may be kept with; « forfait » alone is offered since 24/12/2026. A commission is invoiced by its remittance only. */
export const MANUAL_INVOICE_TEMPLATES = ['frais', 'forfait'] as const;
/** Templates of quote and of contract (question 299). */
export const QUOTE_TEMPLATES = ['amiable', 'judiciaire', 'audit'] as const;
export const CONTRACT_TEMPLATES = ['convention', 'avenant', 'mandat'] as const;
/** What a quote or a contract is about, by its template: the subject of its row and of its preview. */
export const COMMERCIAL_SUBJECTS: Record<string, string> = {
  amiable: 'Recouvrement amiable',
  judiciaire: 'Recouvrement judiciaire',
  audit: 'Audit de portefeuille',
  convention: 'Convention de recouvrement amiable',
  avenant: 'Avenant tarifaire',
  mandat: 'Mandat de recouvrement judiciaire',
};
/** The name of a model, the former ones included (24/12/2026): a draft or a copy may still come from one. */
export const BILLING_MODEL_LABELS: Record<string, string> = {
  frais: 'Refacturation de frais de procédure',
  forfait: 'Facture',
  amiable: 'Devis recouvrement amiable',
  judiciaire: 'Devis recouvrement judiciaire',
  audit: 'Devis audit de portefeuille',
  convention: 'Convention de recouvrement amiable',
  avenant: 'Avenant tarifaire',
  mandat: 'Mandat de recouvrement judiciaire',
};
/** ISO day `months` months after another one (the 31st becomes the last day of a shorter month). */
export function monthsAfter(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number) as [number, number, number];
  const last = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10);
}
/** An issued quote or contract as the API reads it. */
export interface CommercialRead {
  kind: 'QUOTE' | 'CONTRACT';
  validUntil: string | null;
  startsOn: string | null;
  termMonths: number | null;
  renewable: boolean | null;
  noticeMonths: number | null;
  decision: 'ACCEPTED' | 'REFUSED' | 'SIGNED' | null;
}
/**
 * The status of a quote or a contract is never written (question 299): the answer noted, the validity of a quote, and for a
 * contract signed without renewal, its end and its notice say it. With the duration a contract shows instead of an amount.
 */
export function commercialStatus(
  doc: CommercialRead,
  today: string,
): { status: string; tone: 'success' | 'marine' | 'warning' | 'danger' | 'neutral'; duration: string | null; decidable: boolean } {
  if (doc.kind === 'QUOTE') {
    if (doc.decision === 'ACCEPTED') return { status: 'Accepté', tone: 'success', duration: null, decidable: false };
    if (doc.decision === 'REFUSED') return { status: 'Refusé', tone: 'neutral', duration: null, decidable: false };
    // Expired, it may still be refused: accepted, no more.
    if (doc.validUntil && doc.validUntil < today) return { status: 'Expiré', tone: 'neutral', duration: null, decidable: true };
    return { status: 'En attente', tone: 'warning', duration: null, decidable: true };
  }
  const months = doc.termMonths ?? 0;
  const ends = doc.startsOn ? monthsAfter(doc.startsOn, months) : null;
  const last = ends ? new Date(Date.parse(`${ends}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10) : null;
  const duration =
    doc.renewable || !last ? `${months} mois, reconductible` : `${months} mois, jusqu’au ${last.slice(8, 10)}/${last.slice(5, 7)}/${last.slice(0, 4)}`;
  if (doc.decision !== 'SIGNED') return { status: 'En attente de signature', tone: 'warning', duration, decidable: true };
  if (!doc.renewable && ends) {
    if (today >= ends) return { status: 'Terminé', tone: 'neutral', duration, decidable: false };
    if (today >= monthsAfter(ends, -(doc.noticeMonths ?? 0))) return { status: 'À renouveler', tone: 'danger', duration, decidable: false };
  }
  return { status: 'Signé', tone: 'success', duration, decidable: false };
}
export interface ContractTerms {
  startsOn: string;
  termMonths: number;
  renewable: boolean;
  noticeMonths: number;
}
/**
 * The terms of a contract as typed (« 01/01/2027 », « 12 mois, reconductible », « 3 mois »): what they say of its dates,
 * or null when one is missing or written otherwise. The rate, the fee and the payment plans are printed as typed.
 */
export function readContractTerms(terms: readonly { id: string; value: string }[]): ContractTerms | null {
  const value = (id: string) => terms.find((item) => item.id === id)?.value.trim() ?? '';
  const start = /^(\d{2})\/(\d{2})\/(\d{4})$/u.exec(value('start'));
  const term = /^(\d{1,3}) mois, (reconductible|non reconductible)$/u.exec(value('term'));
  const notice = /^(\d{1,2}) mois$/u.exec(value('notice'));
  if (!start || !term || !notice || !/^\d+(?:,\d+)? % HT$/u.test(value('rate')) || !/^\d+(?:[,.]\d+)? € HT$/u.test(value('fee'))) return null;
  const startsOn = `${start[3]}-${start[2]}-${start[1]}`;
  const day = new Date(`${startsOn}T12:00:00Z`);
  if (Number.isNaN(day.getTime()) || day.toISOString().slice(0, 10) !== startsOn) return null;
  const termMonths = Number(term[1]);
  const noticeMonths = Number(notice[1]);
  if (termMonths < 1 || termMonths > 120 || noticeMonths > 24) return null;
  return { startsOn, termMonths, renewable: term[2] === 'reconductible', noticeMonths };
}
/** « PDF » of an invoice or a credit note: the request, written by the worker and then read once ready. */
export const billingPdfAsked = z.object({ id: z.string() });
export const billingData = z.object({
  firm: z.object({
    name: z.string(),
    address: z.string(),
    phone: z.string(),
    /** « E-mail administratif » (26/12/2026). */
    email: z.string(),
    siren: z.string(),
    vat: z.string(),
    signer: z.string(),
    /** What the Word files of the templates print besides (24/12/2026). */
    legalForm: z.string(),
    rcs: z.string(),
    lateRate: z.string(),
  }),
  clients: z.array(z.object({ id: z.string(), name: z.string(), legal: z.string(), siren: z.string(), address: z.string(), signer: z.string() })),
  documents: z.array(billingDocument),
  drafts: z.array(billingDraft).optional(),
  /** Provisional, for the types that have a series: drawn at the issuance only. */
  nextNumbers: z.partialRecord(billingType, z.string()),
  /** The quotes and the contracts; the figures of the invoices are those of `billingStatistics`. */
  stats: z.array(z.object({ label: z.string(), value: z.string(), sub: z.string(), tone: z.enum(['default', 'danger', 'warning']).optional() })),
});
export type BillingData = z.infer<typeof billingData>;
export const billingPeriod = z.enum(['month', 'quarter', 'year']);
export type BillingPeriod = z.infer<typeof billingPeriod>;
/** How many periods before the current one the statistics go back. */
export const BILLING_PERIODS_BACK = 120;
/** GET /billing/statistics: the period, and how many of them before the current one; an unknown period is refused. */
export const billingStatisticsQuery = z.object({
  period: billingPeriod.default('year'),
  back: z.coerce.number().int().min(0).max(BILLING_PERIODS_BACK).default(0),
});
/** The days of a period, those it is compared with, and how both are named: « en décembre 2026 », « novembre 2026 à la même date ». */
export function billingPeriodDays(period: BillingPeriod, back: number, today: string) {
  const span = { month: 1, quarter: 3, year: 12 }[period];
  const [year, month] = today.split('-').map(Number) as [number, number];
  const opening = `${year}-${String(Math.floor((month - 1) / span) * span + 1).padStart(2, '0')}-01`;
  const name = (day: string) => {
    const quarter = Math.floor((Number(day.slice(5, 7)) - 1) / 3) + 1;
    if (period === 'month') return monthText(day);
    return period === 'year' ? day.slice(0, 4) : `${quarter}${quarter === 1 ? 'er' : 'e'} trimestre ${day.slice(0, 4)}`;
  };
  const from = monthsAfter(opening, -back * span);
  const to = daysLater(monthsAfter(from, span), -1);
  const previousFrom = monthsAfter(from, -span);
  // A period under way is compared with the same days of the one before, never with the whole of it.
  const running = today < to;
  return {
    from,
    to,
    previousFrom,
    previousTo: running ? monthsAfter(today, -span) : daysLater(from, -1),
    label: name(from),
    inLabel: `${period === 'quarter' ? 'au' : 'en'} ${name(from)}`,
    previousLabel: `${name(previousFrom)}${running ? ' à la même date' : ''}`,
  };
}
const invoiceFigure = z.object({ amount: cents, count: z.number().int() });
/** GET /billing/statistics. Amounts in cents, with tax unless `net`; `due` and `late` as of today, whatever the period. */
export const billingStatistics = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  label: z.string(),
  inLabel: z.string(),
  previousLabel: z.string(),
  /** Before tax (`net`) and with it, the credit notes issued in the period taken off; `previous` before tax. */
  invoiced: z.object({ net: cents, gross: cents, count: z.number().int(), previous: cents }),
  /** Settled in the period: retained from a remittance, or noted by hand. */
  collected: invoiceFigure.extend({ previous: cents }),
  creditNotes: z.object({ net: cents, count: z.number().int() }),
  due: invoiceFigure,
  late: invoiceFigure,
  /** Days from the issuance to the settlement of the invoices typed by hand settled in the period; null when none was. */
  delay: z.object({ days: z.number().int().nullable(), count: z.number().int() }),
  /** Twelve months, the last one that of the end of the period, or the current one. */
  months: z.array(z.object({ month: z.iso.date(), invoiced: cents, collected: cents })),
  /** Those invoiced or collected in the period, or who still owe something. */
  creditors: z.array(z.object({ id: z.string(), name: z.string(), invoiced: cents, collected: cents, due: cents })),
});
export type BillingStatistics = z.infer<typeof billingStatistics>;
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
/**
 * The very page a document being typed would print (27/12/2026), written by what writes its PDF; nothing is kept nor numbered.
 * `missing`: the values of Paramètres › Cabinet empty or between brackets, without which it is neither issued nor printed.
 */
export const billingPreview = z.object({ html: z.string(), missing: z.array(z.string()) });
export type BillingPreview = z.infer<typeof billingPreview>;
export const vatNumber = (siren: string) => {
  const digits = siren.replace(/\s/g, '');
  return `FR${String((12 + 3 * (Number(digits) % 97)) % 97).padStart(2, '0')} ${siren}`;
};

const person = { firstName: z.string().trim().min(1).max(NAME_MAX, atMost(NAME_MAX)), lastName: z.string().trim().min(1).max(NAME_MAX, atMost(NAME_MAX)) };
/** What may be corrected on an account: the names, and the address of a creditor's account (a staff address is its mailbox). */
export const memberChanges = z.object({
  ...person,
  email: z.email().max(EMAIL_MAX, atMost(EMAIL_MAX)).toLowerCase(),
  /** « Identifiant de connexion » of a collaborator (19/12/2026); left out, it stays as it is. Never for a creditor. */
  login: staffLogin.optional(),
});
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
