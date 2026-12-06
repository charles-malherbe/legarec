import { describe, expect, it } from 'vitest';
import { dayOf } from '../../platform/format';
import { capOf, capPeriod, promisedUntil, suspensionOf } from './contact-rules';

describe('the caps of contacts', () => {
  it('counts a cap over the week from Monday, or the month for letters, and keeps the strict one when unreadable', () => {
    expect(capPeriod('CALL', '2026-11-26')).toEqual(['2026-11-23', '2026-11-29']);
    expect(capPeriod('LETTER', '2026-02-10')).toEqual(['2026-02-01', '2026-02-28']);
    expect(capOf('SMS', () => '3')).toEqual({ cap: 3, unit: 'SMS par semaine' });
    expect(capOf('SMS', () => 'beaucoup').cap).toBe(1);
  });
});

describe('the state of a case (question 218)', () => {
  it('holds the reminders until the day of the last promise of payment, included, in Paris', () => {
    const last = [{ promiseOn: new Date('2026-12-10T00:00:00Z') }];
    expect(promisedUntil(last, '2026-12-09')).toBe('2026-12-10');
    expect(promisedUntil(last, '2026-12-10')).toBe('2026-12-10');
    expect(promisedUntil(last, '2026-12-11')).toBeNull();
    // 23:59 in Paris, then half past midnight: 23:30 in UTC is already the next day there.
    expect(promisedUntil(last, dayOf(new Date('2026-12-10T22:59:00Z')))).toBe('2026-12-10');
    expect(promisedUntil(last, dayOf(new Date('2026-12-10T23:30:00Z')))).toBeNull();
    expect(promisedUntil([], '2026-12-09')).toBeNull();
  });

  it('says a dispute first, then a plan that is respected, then a promise', () => {
    expect(suspensionOf('REMINDER', 0, '2026-12-10')).toBe('PROMISE_PENDING');
    expect(suspensionOf('REMINDER', 1, '2026-12-10')).toBe('PLAN_RESPECTED');
    expect(suspensionOf('LITIGATION', 1, '2026-12-10')).toBe('CASE_DISPUTED');
    // The status « Promesse » says no day: it holds nothing by itself.
    expect(suspensionOf('PROMISE', 0, null)).toBeNull();
  });
});
