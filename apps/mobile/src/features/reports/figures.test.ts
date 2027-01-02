import { describe, expect, it } from 'vitest';
import { endedMonths, moved, openingPeriod, rateText, templateSummary } from './figures';

const bars = (filled: number) => Array.from({ length: 12 }, (_, index) => ({ label: String(index), entrusted: index < filled ? 100 : 0, recovered: 0 }));
const report = (filled: number) => ({ text: '', kpis: [], bars: bars(filled) });
const periods = (month: number, year: number) => ({ periods: { month: report(month), quarter: report(0), year: report(year) } });

describe('reports', () => {
  it('opens on the year, or on the month while the year has too little to show', () => {
    expect(openingPeriod()).toBe('year');
    expect(openingPeriod(periods(2, 3))).toBe('year');
    expect(openingPeriod(periods(2, 2))).toBe('month');
    expect(openingPeriod(periods(0, 1))).toBe('year');
  });
  it('gives no rate when nothing was entrusted', () => {
    expect([rateText(50, 200), rateText(1, 0)]).toEqual(['25\u00a0%', '—']);
  });
  it('moves a part one step, never beyond the ends', () => {
    expect(moved(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moved(['a', 'b'], 1, 1)).toEqual(['a', 'b']);
  });
  it('offers the twelve ended months, across the year', () => {
    const months = endedMonths('2026-02-10');
    expect(months).toHaveLength(12);
    expect(months.slice(0, 2)).toEqual([
      { value: '2026-01', label: 'janvier 2026' },
      { value: '2025-12', label: 'décembre 2025' },
    ]);
  });
  it('says what a template holds', () => {
    const summary = templateSummary({ period: 'month', sections: ['KEY_FIGURES', 'TEAM'], sheets: [{ sheet: 'OUTCOMES', columns: ['OUTCOME', 'SHARE'] }] });
    expect(summary.map(({ v }) => v)).toEqual(['Mois', 'Chiffres clés, Performance des collaborateurs', 'Issue des dossiers clos (Issue, Part (%))']);
  });
});
