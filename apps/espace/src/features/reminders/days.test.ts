import { describe, expect, it } from 'vitest';
import { addDays, addMonths, periodOf, weekNumber, weekOf } from './days';

describe('the days of the agenda', () => {
  it('goes from a month to another on the same day, or its last one', () => {
    expect(addMonths('2026-11-21', 1)).toBe('2026-12-21');
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(addMonths('2026-01-15', -1)).toBe('2025-12-15');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('numbers the weeks as the calendars do, over the new year too', () => {
    expect(weekNumber('2026-11-21')).toBe(47);
    expect(weekNumber('2026-12-28')).toBe(53);
    expect(weekNumber('2027-01-03')).toBe(53);
    expect(weekNumber('2027-01-04')).toBe(1);
  });
  it('goes by day, by week or by month, with the name of what it shows', () => {
    expect(weekOf('2026-11-21')).toEqual(['2026-11-16', '2026-11-22']);
    const week = periodOf('week', '2026-11-30');
    expect([week.from, week.to, week.go(1), week.go(-1)]).toEqual(['2026-11-30', '2026-12-06', '2026-12-07', '2026-11-23']);
    expect(week.label).toBe('30 nov. – 6 déc. 2026');
    expect(periodOf('week', '2026-11-21').label).toBe('16 – 22 nov. 2026');
    const month = periodOf('month', '2027-02-10');
    expect([month.from, month.to, month.label]).toEqual(['2027-02-01', '2027-02-28', 'Février 2027']);
    expect(periodOf('list', '2027-02-10')).toMatchObject({ from: '2027-02-01', to: '2027-02-28' });
    expect(periodOf('day', '2026-11-21')).toMatchObject({ from: '2026-11-21', to: '2026-11-21', label: 'Samedi 21 novembre 2026' });
  });
});
