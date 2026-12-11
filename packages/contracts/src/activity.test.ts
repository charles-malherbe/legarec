import { describe, expect, it } from 'vitest';
import { ACTIVITY_WEEKS, activityStart, reached, workedDays } from './activity';

describe('the activity of a collaborator', () => {
  it('starts on a Monday, so many weeks back, today included', () => {
    for (const today of ['2026-12-07', '2026-12-11', '2026-12-13']) {
      const start = activityStart(today);
      expect(start).toBe('2026-06-15');
      expect(new Date(`${start}T12:00:00Z`).getUTCDay()).toBe(1);
      expect((Date.parse('2026-12-07') - Date.parse(start)) / 86_400_000 / 7).toBe(ACTIVITY_WEEKS - 1);
    }
  });
  it('counts the days worked, without week-ends nor public holidays', () => {
    expect(workedDays('2026-12-11')).toBe(9);
    expect(workedDays('2026-12-31')).toBe(22);
    expect(workedDays('2026-11-01')).toBe(0);
  });
  it('says nothing of a goal nobody set, and never goes beyond 100 %', () => {
    expect(reached('calls', 4, 0)).toEqual([]);
    expect(reached('cashed', 300, 200)).toEqual([{ id: 'cashed', done: 300, goal: 200, percent: 100 }]);
  });
});
