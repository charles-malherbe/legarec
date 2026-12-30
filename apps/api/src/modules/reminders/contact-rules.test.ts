import { describe, expect, it } from 'vitest';
import { dayOf } from '../../platform/format';
import { capOf, capPeriod, heldUntil, lastSendingOf, promisedUntil, suspensionOf } from './contact-rules';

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

  it('says a collective procedure first, then a dispute, then a plan that is respected, then a promise', () => {
    expect(suspensionOf('REMINDER', 0, '2026-12-10', false)).toBe('PROMISE_PENDING');
    expect(suspensionOf('REMINDER', 1, '2026-12-10', false)).toBe('PLAN_RESPECTED');
    expect(suspensionOf('LITIGATION', 1, '2026-12-10', false)).toBe('CASE_DISPUTED');
    // Watch of the BODACC: before anything else, a promise or a plan included.
    expect(suspensionOf('LITIGATION', 1, '2026-12-10', true)).toBe('DEBTOR_INSOLVENT');
    expect(suspensionOf('REMINDER', 0, null, true)).toBe('DEBTOR_INSOLVENT');
    // The status « Promesse » says no day: it holds nothing by itself.
    expect(suspensionOf('PROMISE', 0, null, false)).toBeNull();
  });
});

describe('the gap after the last sending (29/12/2026)', () => {
  const line = (over: object) => ({
    channel: 'EMAIL',
    template: 'FIRM',
    status: 'SENT',
    confirmedAt: null,
    createdAt: new Date('2026-12-01T10:00:00Z'),
    sentAt: new Date('2026-12-01T10:05:00Z'),
    ...over,
  });
  it('holds a reminder seven days, whatever the channel, the day counted in Paris', () => {
    const lines = [line({}), line({ channel: 'REGISTERED_LETTER', sentAt: new Date('2026-12-05T23:30:00Z') })];
    expect(lastSendingOf(lines)).toMatchObject({ channel: 'REGISTERED_LETTER' });
    expect(heldUntil(lines, '2026-12-12')).toBe('2026-12-13');
    expect(heldUntil(lines, '2026-12-13')).toBeNull();
  });
  it('counts one on its way, never one that failed nor the notice of an answer', () => {
    expect(heldUntil([line({ status: 'QUEUED', sentAt: null })], '2026-12-02')).toBe('2026-12-08');
    expect(lastSendingOf([line({ status: 'FAILED' }), line({ template: 'PORTAL_NOTICE' })])).toBeNull();
    expect(lastSendingOf([line({ status: 'FAILED', sentAt: null, confirmedAt: new Date('2026-12-02T10:00:00Z') })])).not.toBeNull();
    expect(heldUntil([], '2026-12-02')).toBeNull();
  });
});
