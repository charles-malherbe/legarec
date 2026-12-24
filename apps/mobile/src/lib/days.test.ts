import { describe, expect, it } from 'vitest';
import { byDay, longDay, shifted, spanOf } from './days';

describe('periods of a list', () => {
  it('goes from Monday to Sunday, and to the last day of the month', () => {
    expect(spanOf('week', '2026-11-22')).toMatchObject({ from: '2026-11-16', to: '2026-11-22' });
    expect(spanOf('week', '2026-11-23')).toMatchObject({ from: '2026-11-23', to: '2026-11-29' });
    expect(spanOf('month', '2028-02-10')).toMatchObject({ from: '2028-02-01', to: '2028-02-29', label: 'Février 2028' });
    expect(spanOf('day', '2026-12-24')).toMatchObject({ from: '2026-12-24', to: '2026-12-24', label: 'Jeudi 24 décembre 2026' });
  });
  it('never skips a short month', () => {
    expect(shifted('month', '2026-01-31', 1)).toBe('2026-02-01');
    expect(shifted('month', '2026-01-31', -1)).toBe('2025-12-01');
    expect(shifted('week', '2026-12-28', 1)).toBe('2027-01-04');
  });
  it('puts one heading before the items of a day', () => {
    const items = ['a', 'b', 'c'].map((id, index) => ({ id, on: index < 2 ? '2026-12-24' : '2026-12-25' }));
    expect(byDay(items, (item) => item.on).map((row) => row.id)).toEqual(['day-2026-12-24', 'a', 'b', 'day-2026-12-25', 'c']);
    expect(longDay('2026-12-24')).toBe('Jeudi 24 décembre');
  });
});
