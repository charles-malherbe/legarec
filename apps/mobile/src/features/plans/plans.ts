import { ENDED_PLAN_STATES, OPEN_PLAN_STATES, type PaymentPlan } from '@legarec/contracts';
import { debtorName } from '../../lib/cases';
import type { Tone } from '../../ui/theme';

type Installment = PaymentPlan['installments'][number];

export const nameOf = (plan: Pick<PaymentPlan, 'debtor' | 'identifier'>) => debtorName({ name: plan.debtor, identifier: plan.identifier });
export const PLAN_TONE: Record<PaymentPlan['state'], Tone> = {
  ON_TRACK: 'success',
  DEFAULT: 'danger',
  PENDING_MANAGER: 'warning',
  WAITING_CREDITOR: 'info',
  WAITING_DEBTOR: 'info',
  DONE: 'neutral',
  CANCELLED: 'neutral',
  EXPIRED: 'warning',
};
export const METHOD = { CHEQUE: 'Chèque', TRANSFER: 'Virement' } as const;

export const isOpen = (plan: PaymentPlan) => OPEN_PLAN_STATES.includes(plan.state);
export const isEnded = (plan: PaymentPlan) => ENDED_PLAN_STATES.includes(plan.state);
const isRunning = (plan: PaymentPlan) => plan.state === 'ON_TRACK' || plan.state === 'DEFAULT';
export const paid = (plan: PaymentPlan) => plan.installments.filter((item) => item.state === 'PAID').length;
export const paidAmount = (plan: PaymentPlan) => plan.installments.reduce((sum, item) => sum + (item.state === 'PAID' ? item.amount : 0), 0);
/** The next installment to come: the one a reminder is about. */
export const next = (plan: PaymentPlan) => plan.installments.find((item) => item.state === 'UPCOMING');
/** The installment a plan waits for: the oldest one not paid. */
export const awaited = (plan: PaymentPlan) => (isEnded(plan) ? undefined : plan.installments.find((item) => item.state !== 'PAID'));
/** Not paid, and their date has passed, in a plan that runs. */
export const overdue = (plan: PaymentPlan, today: string) =>
  isRunning(plan) ? plan.installments.filter((item) => item.state !== 'PAID' && item.date < today) : [];
export const remindable = (plan: PaymentPlan) => plan.canAct && isRunning(plan) && next(plan) !== undefined;
/** What asks for something first: the plans in default, then the next installment, the ended ones last. */
export const byUrgency = (a: PaymentPlan, b: PaymentPlan) =>
  Number(isEnded(a)) - Number(isEnded(b)) ||
  Number(b.state === 'DEFAULT') - Number(a.state === 'DEFAULT') ||
  (isEnded(a) ? (b.endedOn ?? '').localeCompare(a.endedOn ?? '') : (awaited(a)?.date ?? '').localeCompare(awaited(b)?.date ?? ''));

export const installmentBadge = (item: Installment, today: string): { label: string; tone: Tone } =>
  item.state === 'PAID'
    ? { label: 'Payée', tone: 'success' }
    : item.state === 'MISSED'
      ? { label: 'Impayée', tone: 'danger' }
      : item.date < today
        ? { label: 'En retard', tone: 'warning' }
        : { label: 'À venir', tone: 'neutral' };
/** The installments of the plans, from the first day to the last. */
export const installmentsOf = (plans: readonly PaymentPlan[]) =>
  plans
    .flatMap((plan) => plan.installments.map((item) => ({ id: `${plan.id}:${item.number}`, plan, item })))
    .sort((a, b) => a.item.date.localeCompare(b.item.date));
