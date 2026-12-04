import { describe, expect, it } from 'vitest';
import { monthlyReportName, monthlyReports } from './portal';

describe('monthly reports of the portal', () => {
  it('names a whole calendar month only', () => {
    expect(monthlyReportName('2026-11-01', '2026-11-30')).toBe('Rapport mensuel – novembre 2026');
    expect(monthlyReportName('2028-02-01', '2028-02-29')).toBe('Rapport mensuel – février 2028');
    expect(monthlyReportName('2026-11-01', '2026-11-29')).toBeNull();
    expect(monthlyReportName('2026-10-16', '2026-11-15')).toBeNull();
    expect(monthlyReportName('2026-11-01', '2026-12-31')).toBeNull();
  });

  it('lists the last twelve months, the latest available on the reporting day of the month after', () => {
    const items = monthlyReports('2026-12-04', 5, null);
    expect(items).toHaveLength(12);
    expect(items[0]).toEqual({
      month: '2026-11',
      name: 'Rapport mensuel – novembre 2026',
      from: '2026-11-01',
      to: '2026-11-30',
      availableOn: '2026-12-05',
      available: false,
    });
    expect(items[1]).toMatchObject({ month: '2026-10', availableOn: '2026-11-05', available: true });
    expect(items[11]).toMatchObject({ month: '2025-12', from: '2025-12-01', to: '2025-12-31' });
    expect(monthlyReports('2026-12-05', 5, null)[0]!.available).toBe(true);
  });

  it('starts with the first mandate, takes the last day of a short month, and is at once available without a reporting day', () => {
    expect(monthlyReports('2026-12-04', 5, '2026-10-15').map((item) => item.month)).toEqual(['2026-11', '2026-10']);
    expect(monthlyReports('2026-03-10', 31, null)[0]).toMatchObject({ month: '2026-02', availableOn: '2026-03-31' });
    expect(monthlyReports('2026-03-10', 31, null)[1]).toMatchObject({ month: '2026-01', availableOn: '2026-02-28' });
    expect(monthlyReports('2026-12-01', null, null)[0]).toMatchObject({ availableOn: '2026-12-01', available: true });
  });
});
