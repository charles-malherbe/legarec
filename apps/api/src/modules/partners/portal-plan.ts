import { planMethod, type PaymentMethod, type PortalCase } from '@legarec/contracts';
import { dayOf } from '../../platform/format';
import { dayText } from '../creditors/mandates';
import { installmentStates } from '../payments/plans';

/** What the creditor reads of the state of a plan (17/12/2026); any other state is not its business. */
export const PLAN_STATES = {
  WAITING_CREDITOR: 'WAITING_CREDITOR',
  WAITING_DEBTOR: 'WAITING_DEBTOR',
  ACTIVE: 'ON_TRACK',
  DEFAULT: 'DEFAULT',
  DONE: 'DONE',
} as const satisfies Record<string, NonNullable<PortalCase['plan']>['state']>;

/** What is read of a plan and of the payments of its case to show it to the creditor. */
export const PORTAL_PLAN_SELECT = {
  status: true,
  totalCents: true,
  method: true,
  createdAt: true,
  installments: { orderBy: { number: 'asc' }, select: { number: true, dueOn: true, amountCents: true } },
} as const;
interface PlanRow {
  status: string;
  totalCents: number;
  method: PaymentMethod;
  createdAt: Date;
  installments: { number: number; dueOn: Date; amountCents: number }[];
}

/**
 * The plan of a case as its creditor reads it, in its space as in the file prepared for it (question 485): its installments
 * filled by the payments received since it was made, cheques returned unpaid apart.
 */
export function portalPlan(plan: PlanRow, payments: readonly { status: string; receivedOn: Date; amountCents: number }[]): PortalCase['plan'] {
  const state = (PLAN_STATES as Partial<Record<string, NonNullable<PortalCase['plan']>['state']>>)[plan.status];
  if (!state) return null;
  const since = dayText(plan.createdAt);
  const paid = payments
    .filter((payment) => payment.status !== 'BOUNCED' && dayText(payment.receivedOn) >= since)
    .reduce((sum, payment) => sum + payment.amountCents, 0);
  const { installments } = installmentStates(
    plan.installments.map((item) => ({ number: item.number, dueOn: dayText(item.dueOn), amount: item.amountCents })),
    paid,
    dayOf(new Date()),
  );
  return { state, total: plan.totalCents, method: planMethod(plan.method), installments };
}
