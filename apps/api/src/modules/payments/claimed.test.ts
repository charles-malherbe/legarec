import { reminderAmount } from '@legarec/contracts';
import { expect, it } from 'vitest';
import { claimedOf, owedOf, type Ledger } from './ledger';

const invoice = (id: string, dueOn: string, principal: number, principalLeft: number, interestDue: number, feesDue: number, feesPaid = 0) => ({
  id,
  dueOn,
  principal,
  principalLeft,
  interestDue,
  feesDue,
  feesPaid,
});
/** One invoice partly paid, one paid but for its indemnity, one of which nothing is left; 30 € of interest paid. */
const ledger = {
  invoices: [
    invoice('b', '2026-03-01', 100_000, 100_000, 5_000, 4_000),
    invoice('a', '2026-01-01', 50_000, 20_000, 2_000, 4_000, 1_000),
    invoice('c', '2026-02-01', 30_000, 0, 0, 4_000),
    invoice('d', '2026-02-02', 10_000, 0, 0, 4_000, 4_000),
  ],
  interestAccrued: 7_000,
  interestPaid: 3_000,
} as unknown as Ledger;

it.each([1, 2, 3])('adds up, invoice by invoice, to the amount of the reminder of level %i', (level) => {
  const claimed = claimedOf(ledger, level);
  expect(claimed.reduce((sum, item) => sum + item.total, 0)).toBe(reminderAmount(level, owedOf(ledger)));
  for (const item of claimed) expect(item.principal - item.paid + item.interest + item.fees).toBe(item.total);
});

it('claims the indemnity from the second reminder and the interest in the last one, the interest paid told to the oldest', () => {
  expect(claimedOf(ledger, 1).map((item) => item.id)).toEqual(['b', 'a']);
  expect(claimedOf(ledger, 2).map(({ id, fees, interest }) => [id, fees, interest])).toEqual([
    ['b', 4_000, 0],
    ['a', 3_000, 0],
    ['c', 4_000, 0],
  ]);
  expect(claimedOf(ledger, 3).map(({ id, interest }) => [id, interest])).toEqual([
    ['b', 4_000],
    ['a', 0],
    ['c', 0],
  ]);
});
