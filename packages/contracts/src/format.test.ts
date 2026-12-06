import { describe, expect, it } from 'vitest';
import { letterSchedule } from './documents';
import { daysLater, monthText } from './format';
import { monthlyReportName } from './portal';

describe('the months and days of the screens', () => {
  it('names a month, the one after or the one before, across a new year', () => {
    expect(monthText('2026-12-06')).toBe('décembre 2026');
    expect(monthText('2026-12-06', 1)).toBe('janvier 2027');
    expect(monthText('2026-12-06', 1, { year: false })).toBe('janvier');
    expect(monthText('2027-01-31', -1)).toBe('décembre 2026');
    expect(monthText('2026-03-31', -1, { year: false })).toBe('février');
    expect(monthlyReportName('2026-11-01', '2026-11-30')).toBe('Rapport mensuel – novembre 2026');
  });

  it('counts days forward and back', () => {
    expect(daysLater('2026-12-06', 7)).toBe('2026-12-13');
    expect(daysLater('2026-12-28', 7)).toBe('2027-01-04');
    expect(daysLater('2026-03-01', -1)).toBe('2026-02-28');
  });

  it('dates the installments of a plan letter from the month after today, as the API opens a plan', () => {
    expect(letterSchedule(100_000, 3, '2026-12-06')).toEqual([
      { date: '2027-01-15', amount: 33_400 },
      { date: '2027-02-15', amount: 33_400 },
      { date: '2027-03-15', amount: 33_200 },
    ]);
    expect(letterSchedule(100_000, 1, '2026-11-23')[0]!.date).toBe('2026-12-15');
  });
});
