import type { CaseStatus } from '@legarec/contracts';
import { lateDays } from '../creditors/late';

/**
 * « Balance âgée » of the dashboard, the one definition (also the block of the templates of the reports, question 471):
 * the principal still owed by each case in progress, by the age of its oldest invoice due and unpaid.
 */
export const AGES: [string, number, number][] = [
  ['0 – 30 j', 0, 30],
  ['31 – 60 j', 31, 60],
  ['61 – 90 j', 61, 90],
  ['Plus de 90 j', 91, Number.POSITIVE_INFINITY],
];
export const CLOSED: CaseStatus[] = ['SETTLED', 'LOST'];
export interface AgedCase {
  status: CaseStatus;
  invoices: { principalCents: number; principalPaidCents: number; dueOn: Date }[];
}
/** The fields of a case the aged balance reads, for `findMany`. */
export const AGED_CASE = { status: true, invoices: { select: { principalCents: true, principalPaidCents: true, dueOn: true } } } as const;

/** Principal still owed. */
export const leftOf = (row: AgedCase) => row.invoices.reduce((sum, invoice) => sum + invoice.principalCents - invoice.principalPaidCents, 0);
/** The due day of the oldest invoice not paid yet. */
export const oldestOf = (row: AgedCase) =>
  row.invoices
    .filter((invoice) => invoice.principalPaidCents < invoice.principalCents)
    .reduce<Date | null>((min, invoice) => (!min || invoice.dueOn < min ? invoice.dueOn : min), null);

/** The cases in progress with what they still owe and their age, the total, and the four brackets with their share. */
export function agedBalance<T extends AgedCase>(cases: T[], today: string) {
  const open = cases.filter((row) => !CLOSED.includes(row.status) && leftOf(row) > 0);
  const ages = open.map((row) => ({ row, days: lateDays(oldestOf(row), today) ?? 0, amount: leftOf(row) }));
  const outstanding = ages.reduce((sum, item) => sum + item.amount, 0);
  const aging = AGES.map(([label, from, to]) => {
    const amount = ages.filter((item) => item.days >= from && item.days <= to).reduce((sum, item) => sum + item.amount, 0);
    return { label, amount, percent: outstanding ? Math.round((amount / outstanding) * 100) : 0 };
  });
  return { open, ages, outstanding, aging };
}
