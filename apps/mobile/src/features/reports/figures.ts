import {
  kpiChangeText,
  REPORT_COLUMN_LABELS,
  REPORT_SECTION_LABELS,
  REPORT_SHEET_LABELS,
  type reportsData,
  type ReportTemplateBody,
  type TeamFigures,
} from '@legarec/contracts';
import type { z } from 'zod';
import { count, euros } from '../../lib/cases';
import type { Figure } from '../../ui/kit';

export type Reports = z.infer<typeof reportsData>;
export type Period = keyof Reports['periods'];
export const PERIOD_LABELS: Record<Period, string> = { month: 'Mois', quarter: 'Trimestre', year: 'Année' };
export const PERIODS = Object.entries(PERIOD_LABELS).map(([value, label]) => ({ value: value as Period, label }));

/** Below this many months with an amount, the year looks empty. */
const FILLED_MONTHS = 3;
/** The year, or the month under way, week by week, while the year has too little to show (ReportsPage.tsx of the web portal). */
export function openingPeriod(data?: Pick<Reports, 'periods'>): Period {
  if (!data) return 'year';
  const filled = (period: Period) => data.periods[period].bars.filter((bar) => bar.entrusted > 0 || bar.recovered > 0).length;
  if (filled('year') >= FILLED_MONTHS) return 'year';
  return filled('month') > 0 ? 'month' : 'year';
}
export const rateText = (recovered: number, entrusted: number) => (entrusted > 0 ? `${count(Math.round((recovered / entrusted) * 100))}\u00a0%` : '—');

/** The key figures of a period. A change is coloured for what the firm collects, never for what it is entrusted. */
export const keyFigures = (data: Reports, period: Period): Figure[] =>
  data.periods[period].kpis.map((item) => ({
    label: item.label,
    value: item.value,
    sub: item.delta,
    tone: item.tone === 'bad' ? 'danger' : undefined,
    trend: item.change && {
      text: kpiChangeText(item.change),
      tone: item.label === 'Nouvelles créances confiées' || item.change.percent === 0 ? 'neutral' : item.change.percent > 0 ? 'success' : 'danger',
    },
  }));
/** The total of the team over the period, with the cases of nobody. */
export function teamFigures(data: Reports, period: Period): Figure[] {
  const total = (key: keyof TeamFigures) => data.team.reduce((sum, row) => sum + row.periods[period][key], 0);
  return [
    { label: 'Dossiers en cours', value: count(data.team.reduce((sum, row) => sum + row.cases, 0)) },
    { label: 'Appels', value: count(total('calls')) },
    { label: 'Promesses', value: count(total('promises')) },
    { label: 'Relances', value: count(total('reminders')) },
    { label: 'Recouvré', value: euros(total('recovered') + data.unassigned[period]) },
  ];
}

/** One step up or down in a list; nothing beyond its ends. */
export function moved<T>(list: readonly T[], index: number, step: -1 | 1): T[] {
  const next = [...list];
  const target = index + step;
  if (target < 0 || target >= list.length) return next;
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}
/** What a template holds, in words: the parts of the PDF, then the sheets of the Excel file. */
export const templateSummary = (template: Pick<ReportTemplateBody, 'period' | 'sections' | 'sheets'>) => [
  { k: 'Période par défaut', v: PERIOD_LABELS[template.period] },
  { k: 'PDF', v: template.sections.map((section) => REPORT_SECTION_LABELS[section]).join(', ') },
  {
    k: 'Excel',
    v: template.sheets
      .map((item) => {
        const labels = REPORT_COLUMN_LABELS[item.sheet] as Record<string, string>;
        return `${REPORT_SHEET_LABELS[item.sheet]} (${item.columns.map((column) => labels[column]).join(', ')})`;
      })
      .join(' ; '),
  },
];

export const monthLabel = (month: string) =>
  new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
    Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1, 1),
  );
/** The twelve ended months, the last one first. */
export function endedMonths(today: string): { value: string; label: string }[] {
  const [year, month] = today.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, index) => {
    const value = new Date(Date.UTC(year, month - 2 - index, 1)).toISOString().slice(0, 7);
    return { value, label: monthLabel(value) };
  });
}
