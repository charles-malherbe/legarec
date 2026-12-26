import { z } from 'zod';
import { atMost, ID_MAX } from './limits';
import { cents } from './money';

export const reminderType = z.enum(['EMAIL', 'SMS', 'CALL', 'LETTER', 'INSTALLMENT', 'COURT_DEADLINE']);
export type ReminderType = z.infer<typeof reminderType>;
export const REMINDER_LABELS: Record<ReminderType, string> = {
  EMAIL: 'E-mail',
  SMS: 'SMS',
  CALL: 'Appel',
  LETTER: 'Courrier / LRAR',
  INSTALLMENT: 'Échéance',
  COURT_DEADLINE: 'Délai judiciaire',
};
export const reminder = z.object({
  id: z.string(),
  date: z.iso.date(),
  time: z.string().nullable(),
  type: reminderType,
  debtor: z.string(),
  caseId: z.string().nullable(),
  creditorId: z.string().nullable(),
  creditor: z.string(),
  title: z.string(),
  done: z.boolean(),
  automatic: z.boolean(),
  officerId: z.string().nullable(),
  canAct: z.boolean(),
  /** Set when the reminder exceeds the contact caps or the allowed hours. */
  limit: z.string().nullable(),
});
export type Reminder = z.infer<typeof reminder>;
export const agenda = z.object({
  today: z.iso.date(),
  items: z.array(reminder),
  weekly: z.object({ emails: z.number().int(), sms: z.number().int(), letters: z.number().int() }),
});

export const newReminder = z.object({
  caseId: z.string().min(1, { error: 'Choisissez un débiteur.' }).max(ID_MAX),
  type: z.enum(['EMAIL', 'SMS', 'CALL', 'LETTER']),
  date: z.iso.date({ error: 'Choisissez une date.' }),
  time: z.union([z.literal(''), z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u)], { error: 'Saisissez une heure, par exemple 10:00.' }),
  title: z.string().trim().min(1, { error: 'Indiquez l’objet de la relance.' }).max(200, atMost(200)),
});
/** Cases the user may act on, and the reminders that would exceed the limits. */
export const reminderTargets = z.object({
  items: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      creditor: z.string(),
      /** Searched too (11/12/2026). */ reference: z.string().optional(),
      siret: z.string().nullable().optional(),
    }),
  ),
});
export const reminderPlanned = z.object({ id: z.string(), limit: z.string().nullable() });

/**
 * Where a plan stands. In default once an installment stays unpaid beyond the tolerance of Paramètres › Règles et
 * validations (8 days by default, choice of the user of 17/12/2026, instead of the first day of question 145): no « late »
 * plan. `PENDING_MANAGER`, `DONE`, `CANCELLED` and `EXPIRED` are shown since 17/12/2026.
 */
export const planState = z.enum(['ON_TRACK', 'DEFAULT', 'PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'DONE', 'CANCELLED', 'EXPIRED']);
export type PlanState = z.infer<typeof planState>;
export const PLAN_STATE_LABELS: Record<PlanState, string> = {
  ON_TRACK: 'À jour',
  DEFAULT: 'En défaut',
  /** 17/12/2026: au-delà de la durée du mandat, avant l'accord du créancier. */
  PENDING_MANAGER: 'Validation Responsable',
  WAITING_CREDITOR: 'Accord créancier',
  /** Hors maquette : proposé, pas encore accepté dans l'espace du débiteur (question 145). */
  WAITING_DEBTOR: 'Accord débiteur',
  DONE: 'Terminé',
  CANCELLED: 'Annulé',
  EXPIRED: 'Expiré',
};
/** The plans that may still change: one at a time per case (`payment_plans_one_open`). */
export const OPEN_PLAN_STATES: readonly PlanState[] = ['ON_TRACK', 'DEFAULT', 'PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR'];
/** Ended: paid, cancelled or never signed. */
export const ENDED_PLAN_STATES: readonly PlanState[] = ['DONE', 'CANCELLED', 'EXPIRED'];

/**
 * The days of the plans in Paramètres › Règles et validations (17/12/2026), each bounded as PostgreSQL bounds it
 * (`app.plan_days`): the tolerance before a default, the life of a proposal not signed, and the reminder before an
 * installment. An unreadable value takes the default.
 */
export const PLAN_DAYS = {
  tolerance: { field: 'plan-tolerance', fallback: 8, min: 1, max: 30, options: ['8 jours', '5 jours', '10 jours', '15 jours'] },
  expiry: { field: 'plan-expiry', fallback: 5, min: 3, max: 60, options: ['5 jours', '8 jours', '15 jours', '30 jours'] },
  reminder: { field: 'plan-reminder', fallback: 3, min: 1, max: 15, options: ['3 jours', '1 jour', '2 jours', '5 jours', '7 jours'] },
} as const;
export type PlanDays = Record<keyof typeof PLAN_DAYS, number>;
export function planDaysOf(setting: (field: string) => string): PlanDays {
  const read = (key: keyof typeof PLAN_DAYS) => {
    const { field, fallback, min, max } = PLAN_DAYS[key];
    const value = Number.parseInt(/^\d{1,2}/u.exec(setting(field).trim())?.[0] ?? '', 10);
    return Number.isInteger(value) ? Math.min(Math.max(value, min), max) : fallback;
  };
  return { tolerance: read('tolerance'), expiry: read('expiry'), reminder: read('reminder') };
}
/** `2026-01-15` plus `days`. */
export const dayPlus = (day: string, days: number): string => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
/**
 * In default (17/12/2026): an installment still unpaid once the tolerance has passed. Due on 15/01 with 8 days of
 * tolerance, the plan is in default on 24/01, not before.
 */
export const pastTolerance = (installments: readonly { date: string; state: 'PAID' | 'MISSED' | 'UPCOMING' }[], today: string, tolerance: number) =>
  installments.some((row) => row.state !== 'PAID' && dayPlus(row.date, tolerance) < today);
export const installment = z.object({ number: z.number().int(), date: z.iso.date(), amount: cents, state: z.enum(['PAID', 'MISSED', 'UPCOMING']) });
export const paymentPlan = z.object({
  id: z.string(),
  caseId: z.string(),
  debtor: z.string(),
  identifier: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  total: cents,
  state: planState,
  method: z.enum(['CHEQUE', 'TRANSFER']),
  installments: z.array(installment),
  canAct: z.boolean(),
  /** « Supprimer » (22/12/2026): never signed nor accepted, still open or ended, by whoever acts on its case. */
  canDelete: z.boolean(),
  /** Signed by its debtor (question 449): when, by whom, how the code came, and the signed PDF once written. */
  signature: z
    .object({ signedAt: z.string(), signer: z.string(), channel: z.enum(['SMS', 'EMAIL']), signedDocumentId: z.string().nullable() })
    .nullable()
    .optional(),
  /** Sent back with « Modifier le plan » and « Annuler le plan »: a plan changed since is refused (409). */
  version: z.number().int(),
  /** Who holds the case (filter « Gestionnaire », 17/12/2026); null without one. */
  officerId: z.string().nullable(),
  officer: z.string().nullable(),
  /** A new version of a plan that it replaced (« Modifier le plan »): the day the previous one was asked. */
  replacesOn: z.iso.date().nullable(),
  /** Proposed and not signed: the day it expires (Paramètres › Règles et validations, 5 days by default). */
  expiresOn: z.iso.date().nullable(),
  /** Paid, cancelled or expired: the day it ended, and why it was cancelled. */
  endedOn: z.iso.date().nullable(),
  cancelReason: z.string().nullable(),
});
export type PaymentPlan = z.infer<typeof paymentPlan>;
/**
 * « Vérifier la signature » (question 449): the proof kept, and its checks made again now: the seal computed again on the
 * facts kept, and the fingerprint of the PDF read computed again on the file stored.
 */
export const planSignatureProof = z.object({
  planId: z.string(),
  signer: z.string(),
  signedAt: z.string(),
  ip: z.string().nullable(),
  userAgent: z.string(),
  channel: z.enum(['SMS', 'EMAIL']),
  destination: z.string(),
  /** The whole number the code went to, for the team alone (26/12/2026); null by e-mail and before that day. */
  phone: z.string().nullable(),
  consentText: z.string(),
  consentVersion: z.string(),
  documentSha256: z.string(),
  seal: z.string(),
  signedDocumentId: z.string().nullable(),
  sealValid: z.boolean(),
  documentValid: z.boolean(),
});
export type PlanSignatureProof = z.infer<typeof planSignatureProof>;
export const planRequest = z.object({
  id: z.string(),
  /**
   * `MANAGER`: a plan beyond the months of the mandate, for the Responsable (question 86). `DEBTOR`: a plan asked by the
   * debtor from its space (17/12/2026), answered by proposing one; the message stays in E-mails.
   */
  kind: z.enum(['MANAGER', 'DEBTOR']),
  caseId: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  plan: z.string(),
  origin: z.string(),
  flag: z.string(),
  tone: z.enum(['warning', 'info', 'danger']),
  decision: z.enum(['APPROVED', 'REFUSED']).nullable(),
  /** Sent back with the decision: a plan changed since is refused (409). */
  version: z.number().int(),
  /** The person may propose a plan on the case of a debtor's request. */
  canAct: z.boolean(),
});
/** `thresholdMonths`: the months of the mandate of the creditor without its consent (17/12/2026), else of Paramètres. */
export const planSimulation = z.object({
  caseId: z.string(),
  debtor: z.string(),
  creditor: z.string(),
  balance: cents,
  ownedByDirector: z.boolean(),
  thresholdMonths: z.number().int(),
});
export type PlanSimulation = z.infer<typeof planSimulation>;
/** Rates typed each semester (question 75), and the semesters that lack one while interest runs. */
export const interestRates = z.object({
  items: z.array(
    z.object({ kind: z.enum(['ECB', 'LEGAL_INDIVIDUAL']), validFrom: z.iso.date(), rateBp: z.number().int(), enteredBy: z.string(), updatedAt: z.string() }),
  ),
  canEdit: z.boolean(),
});
export const plansData = z.object({
  plans: z.array(paymentPlan),
  requests: z.array(planRequest),
  canValidate: z.boolean(),
  thresholdMonths: z.number().int(),
  /** The days of Paramètres › Règles et validations (17/12/2026): tolerance before a default, life of a proposal. */
  days: z.object({ tolerance: z.number().int(), expiry: z.number().int(), reminder: z.number().int() }),
  stats: z.object({
    active: z.number().int(),
    remaining: cents,
    nextMonth: cents,
    nextMonthCount: z.number().int(),
    honored: z.number(),
    defaults: z.number().int(),
  }),
  simulation: planSimulation.nullable(),
});

/** « Annuler le plan » (17/12/2026): the reason, kept with the plan, and the version shown. */
/** « Supprimer » a plan never signed (19/12/2026; ended ones since 22/12/2026): these states only, at the version shown. */
export const DISCARDABLE_PLAN_STATES: readonly PlanState[] = ['PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'CANCELLED', 'EXPIRED'];
export const planDiscardBody = z.object({ version: z.number().int().min(1).max(1_000_000) });
export const planCancellationBody = z.object({
  reason: z.string().trim().min(1, { error: 'Indiquez le motif de l’annulation.' }).max(500, { error: '500 caractères au plus.' }),
  version: z.number().int().min(1).max(1_000_000),
});
/** « Modifier le plan » of a plan still open (17/12/2026): the new plan, and the version of the one it replaces. */
export const planRevisionBody = z.object({
  months: z.number().int().min(1).max(60),
  method: z.enum(['TRANSFER', 'CHEQUE']),
  expected: z.number().int().min(0).max(2_000_000_000),
  version: z.number().int().min(1).max(1_000_000),
});

/** The tabs of Échéanciers: « Signature attendue » and « Clos » added on 17/12/2026, « À valider » with the Responsable. */
export const PLAN_TABS = [
  ['all', 'Tous', null],
  ['ok', 'À jour', ['ON_TRACK']],
  ['late', 'En défaut', ['DEFAULT']],
  ['wait', 'À valider', ['PENDING_MANAGER', 'WAITING_CREDITOR']],
  ['signature', 'Signature attendue', ['WAITING_DEBTOR']],
  ['ended', 'Clos', ['DONE', 'CANCELLED', 'EXPIRED']],
] as const satisfies readonly (readonly [string, string, readonly PlanState[] | null])[];
export type PlanTab = (typeof PLAN_TABS)[number][0];
/** Filter « Échéance » (17/12/2026): an installment unpaid past its date, or the next one to pay in a period. */
export const PLAN_DUE_FILTERS = [
  ['all', 'Toutes les échéances'],
  ['late', 'Échéance impayée'],
  ['week', 'Dans les 7 jours'],
  ['month', 'Ce mois-ci'],
  ['next', 'Le mois prochain'],
] as const;
export type PlanDueFilter = (typeof PLAN_DUE_FILTERS)[number][0];
/** What the list of Échéanciers shows, and what « Exporter » writes: the same filters. */
export const plansQuery = z.object({
  tab: z.enum(['all', 'ok', 'late', 'wait', 'signature', 'ended']).catch('all').default('all'),
  method: z.enum(['all', 'TRANSFER', 'CHEQUE']).catch('all').default('all'),
  /** `all`, `none` (no officer) or the id of the person holding the case. */
  officer: z.string().max(ID_MAX).catch('all').default('all'),
  due: z.enum(['all', 'late', 'week', 'month', 'next']).catch('all').default('all'),
  creditor: z.string().max(ID_MAX).catch('all').default('all'),
  query: z.string().max(200).catch('').default(''),
});
export type PlansQuery = z.infer<typeof plansQuery>;

const folded = (text: string) => text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
/** The search of the lists: every word typed, accents and capitals aside, spaces too past three characters. */
export function textMatches(query: string, ...fields: (string | number | null | undefined)[]): boolean {
  const q = folded(query.trim());
  if (!q) return true;
  const text = folded(fields.filter((field) => field !== null && field !== undefined).join(' '));
  const compact = q.replace(/\s/gu, '');
  return text.includes(q) || (compact.length >= 3 && text.replace(/\s/gu, '').includes(compact));
}
const nextDue = (plan: PaymentPlan) => plan.installments.find((row) => row.state !== 'PAID');
/** Whether a plan passes the filter « Échéance » on `today` (a day of Paris). */
export function dueMatches(plan: PaymentPlan, due: PlanDueFilter, today: string): boolean {
  if (due === 'all') return true;
  if (ENDED_PLAN_STATES.includes(plan.state)) return false;
  if (due === 'late') return plan.installments.some((row) => row.state === 'MISSED');
  const next = nextDue(plan);
  if (!next) return false;
  if (due === 'week') return next.date >= today && next.date <= dayPlus(today, 7);
  const month = due === 'month' ? today.slice(0, 7) : new Date(Date.UTC(Number(today.slice(0, 4)), Number(today.slice(5, 7)), 15)).toISOString().slice(0, 7);
  return next.date.startsWith(month);
}
/** The plans of the list, as the screen filters them; the export writes the same ones. */
export function filterPlans(plans: readonly PaymentPlan[], query: PlansQuery, today: string, tab: PlanTab | null = query.tab): PaymentPlan[] {
  const states = PLAN_TABS.find(([id]) => id === tab)?.[2] ?? null;
  return plans.filter(
    (plan) =>
      (query.creditor === 'all' || plan.creditorId === query.creditor) &&
      (states === null || (states as readonly PlanState[]).includes(plan.state)) &&
      (query.method === 'all' || plan.method === query.method) &&
      (query.officer === 'all' || (query.officer === 'none' ? plan.officerId === null : plan.officerId === query.officer)) &&
      dueMatches(plan, query.due, today) &&
      textMatches(query.query, plan.debtor, plan.identifier, plan.creditor, plan.id),
  );
}

/** Equal installments rounded up to the euro; the last one carries the difference. */
export function splitPlan(total: number, months: number): number[] {
  const unit = Math.ceil(total / months / 100) * 100;
  return Array.from({ length: months }, (_, index) => (index === months - 1 ? total - unit * (months - 1) : unit));
}
/** First installment on the 15th of the next month (Paris), then every month: the same for the simulator and the API. */
export function planDates(months: number, today: string): string[] {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  return Array.from({ length: months }, (_, index) => new Date(Date.UTC(year, month + index, 15)).toISOString().slice(0, 10));
}
/** Above the threshold: Collection manager first (except on the Director's own cases), then the creditor. */
export function planApprovals(months: number, threshold: number, ownedByDirector: boolean): ('COLLECTION_MANAGER' | 'CREDITOR')[] {
  if (months <= threshold) return [];
  return ownedByDirector ? ['CREDITOR'] : ['COLLECTION_MANAGER', 'CREDITOR'];
}

export const LITIGATION_STAGES = [
  { code: 'FORMAL_NOTICE', label: 'Mise en demeure', hint: 'Accord créancier, LRAR' },
  { code: 'PAYMENT_ORDER', label: 'Injonction de payer', hint: 'ou procédure simplifiée' },
  { code: 'ENFORCEABLE_TITLE', label: 'Titre exécutoire', hint: 'Signification, délai d’opposition' },
  { code: 'CLOSED', label: 'Clos', hint: 'Recouvré ou irrécouvrable' },
] as const;
export const litigationStage = z.enum(['FORMAL_NOTICE', 'PAYMENT_ORDER', 'ENFORCEABLE_TITLE', 'CLOSED']);
export type LitigationStage = z.infer<typeof litigationStage>;
/** Written agreement of the creditor, when the mandate asks for one (question 163): a box ticked by the team. */
export const litigationConsent = z.enum(['NOT_NEEDED', 'WAITING', 'RECEIVED']);
/** What closing does to the case: settled when nothing is left to pay, otherwise lost. */
export const litigationOutcome = z.enum(['SETTLED', 'LOST']);
/** Litigation in a minimal follow-up (question 163): the stage, the court and the partner; the acts stay with the lawyer. */
export const litigationCase = z.object({
  id: z.string(),
  caseId: z.string(),
  stage: z.number().int().min(0).max(3),
  stageSince: z.iso.date(),
  debtor: z.string(),
  /** « SIRET … », « SIREN … » or « Particulier ». */
  identifier: z.string(),
  creditorId: z.string(),
  creditor: z.string(),
  /** Principal left to pay. */
  amount: cents,
  /** All that is owed today (principal, interest, fees): what closing compares to zero. */
  balance: cents,
  court: z.string(),
  partnerName: z.string(),
  consent: litigationConsent,
  /** Steps of the procedure, from the history of the case. */
  events: z.array(z.object({ title: z.string(), date: z.iso.date(), who: z.string() })),
  version: z.number().int(),
  canAct: z.boolean(),
});
export type LitigationCase = z.infer<typeof litigationCase>;
export const litigationData = z.object({
  cases: z.array(litigationCase),
  stageTotals: z.array(z.object({ count: z.number().int(), amount: cents })),
  stats: z.object({ amount: cents, count: z.number().int(), titles: z.number().int(), waiting: z.number().int() }),
});
