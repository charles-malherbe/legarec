import type { PaymentPlan } from '@legarec/contracts';
import { describe, expect, it } from 'vitest';
import { awaited, byUrgency, installmentBadge, overdue, paidAmount, remindable } from './plans';

const plan = (state: PaymentPlan['state'], states: PaymentPlan['installments'][number]['state'][], part: Partial<PaymentPlan> = {}) =>
  ({
    state,
    canAct: true,
    endedOn: null,
    installments: states.map((each, index) => ({ number: index + 1, date: `2026-1${index}-05`, amount: 10_000, state: each })),
    ...part,
  }) as PaymentPlan;

describe('payment plans', () => {
  it('waits for the oldest installment not paid, and counts what is late', () => {
    const late = plan('DEFAULT', ['PAID', 'MISSED', 'UPCOMING']);
    expect(awaited(late)?.number).toBe(2);
    expect(paidAmount(late)).toBe(10_000);
    expect(overdue(late, '2026-11-20')).toHaveLength(1);
    expect(overdue(plan('WAITING_DEBTOR', ['UPCOMING']), '2026-11-20')).toEqual([]);
    expect(installmentBadge(late.installments[2]!, '2026-12-24').label).toBe('En retard');
  });
  it('recalls only the next installment of a running plan one acts on', () => {
    expect(remindable(plan('ON_TRACK', ['PAID', 'UPCOMING']))).toBe(true);
    expect(remindable(plan('ON_TRACK', ['PAID', 'UPCOMING'], { canAct: false }))).toBe(false);
    expect(remindable(plan('WAITING_DEBTOR', ['UPCOMING']))).toBe(false);
    expect(remindable(plan('DEFAULT', ['PAID', 'MISSED']))).toBe(false);
  });
  it('shows the plans in default first, and the ended ones last', () => {
    const states = [plan('DONE', ['PAID'], { endedOn: '2026-11-01' }), plan('ON_TRACK', ['UPCOMING']), plan('DEFAULT', ['PAID', 'MISSED'])];
    expect(states.sort(byUrgency).map((item) => item.state)).toEqual(['DEFAULT', 'ON_TRACK', 'DONE']);
  });
});
