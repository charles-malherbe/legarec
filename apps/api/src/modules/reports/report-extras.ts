import { compareKpis, type ReportExtras, type ReportTemplateBody, type reportsData, type reportsPeriod } from '@legarec/contracts';
import type { z } from 'zod';
import type { Transaction } from '../../platform/database/database';
import { dayText } from '../creditors/mandates';
import { AGED_CASE, agedBalance } from '../dashboard/aging';
import { installmentStates, PLAN_INSTALLMENTS } from '../payments/plans';
import { readReports } from './reports.service';

type Period = z.infer<typeof reportsPeriod>;
type Data = z.infer<typeof reportsData>;
const MONTHS: Record<Period, number> = { month: 1, quarter: 3, year: 12 };

/** The same day `months` earlier, the last day of a shorter month when it has none (31/03 → 28/02). */
export function monthsBefore(today: string, months: number): string {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.toISOString().slice(0, 7)}-${String(Math.min(day, last)).padStart(2, '0')}`;
}

/** The blocks of question 471 a template holds, in its PDF or its Excel file. */
export function extrasOf(template: Pick<ReportTemplateBody, 'sections' | 'sheets'> | null): Set<'AGED_BALANCE' | 'PAYMENT_PLANS' | 'COMPARISON'> {
  const codes = new Set<string>([...(template?.sections ?? []), ...(template?.sheets ?? []).map((item) => item.sheet)]);
  return new Set((['AGED_BALANCE', 'PAYMENT_PLANS', 'COMPARISON'] as const).filter((code) => codes.has(code)));
}

/**
 * What the template adds to the figures (question 471), read with the rights of whoever asks, as the rest of the report:
 * PostgreSQL decides which cases, plans and payments they read. Only what the template holds is read.
 */
export async function readReportExtras(
  tx: Transaction,
  creditor: string,
  period: Period,
  today: string,
  data: Data,
  needs: ReturnType<typeof extrasOf>,
): Promise<ReportExtras> {
  const only = creditor === 'all' ? {} : { creditorId: creditor };
  const extras: ReportExtras = {};
  if (needs.has('AGED_BALANCE')) {
    // The aged balance of the dashboard, the same definition: the cases in progress, by the age of their oldest debt.
    extras.aging = agedBalance(await tx.case.findMany({ where: only, select: AGED_CASE }), today).aging;
  }
  if (needs.has('PAYMENT_PLANS')) {
    // The plans that run today (as Échéanciers: accepted, on track or in default), installments filled by the payments
    // received since the plan was made, cheques returned unpaid apart.
    const plans = await tx.paymentPlan.findMany({
      where: { ...only, status: { in: ['ACTIVE', 'DEFAULT'] } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { ...PLAN_INSTALLMENTS, totalCents: true, case: { select: { reference: true, depositedName: true, debtor: { select: { name: true } } } } },
    });
    const payments = plans.length
      ? await tx.payment.findMany({
          where: { caseId: { in: [...new Set(plans.map((plan) => plan.caseId))] }, status: { not: 'BOUNCED' } },
          select: { caseId: true, receivedOn: true, amountCents: true },
        })
      : [];
    extras.plans = plans.map((plan) => {
      const since = dayText(plan.createdAt);
      const paid = payments
        .filter((payment) => payment.caseId === plan.caseId && dayText(payment.receivedOn) >= since)
        .reduce((sum, payment) => sum + payment.amountCents, 0);
      const { installments, missed } = installmentStates(
        plan.installments.map((row) => ({ number: row.number, dueOn: dayText(row.dueOn), amount: row.amountCents })),
        paid,
        today,
      );
      const done = installments.filter((row) => row.state === 'PAID').length;
      return {
        debtor: plan.case.depositedName ?? plan.case.debtor.name,
        reference: plan.case.reference,
        total: plan.totalCents,
        paid: done,
        remaining: installments.length - done,
        nextDue: installments.find((row) => row.state !== 'PAID')?.date ?? null,
        late: plan.status === 'DEFAULT' || missed > 0,
      };
    });
  }
  if (needs.has('COMPARISON')) {
    // The key figures of the screen, read again as they stood the same day of the previous period.
    const before = await readReports(tx, creditor, monthsBefore(today, MONTHS[period]));
    extras.comparison = compareKpis(data.periods[period], before.periods[period], before.periods[period].text);
  }
  return extras;
}
