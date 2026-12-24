import { daysLater } from '@legarec/contracts';

/** « 2026-12-24 » is a day of the calendar: written without any time zone. */
export const dayText = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options }).format(new Date(`${day}T12:00:00Z`));
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
/** « Jeudi 24 décembre ». */
export const longDay = (day: string) => capital(dayText(day, { weekday: 'long', day: 'numeric', month: 'long' }));

export type Span = 'day' | 'week' | 'month';
/** The day, the week from Monday or the month around `day`, both ends included. */
export function spanOf(span: Span, day: string): { from: string; to: string; label: string } {
  if (span === 'day') return { from: day, to: day, label: capital(dayText(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })) };
  if (span === 'week') {
    const from = daysLater(day, -((new Date(`${day}T12:00:00Z`).getUTCDay() + 6) % 7));
    const to = daysLater(from, 6);
    return {
      from,
      to,
      label: `Du ${dayText(from, { day: 'numeric', month: 'short' })} au ${dayText(to, { day: 'numeric', month: 'short', year: 'numeric' })}`,
    };
  }
  const from = `${day.slice(0, 7)}-01`;
  return { from, to: daysLater(shifted('month', from, 1), -1), label: capital(dayText(from, { month: 'long', year: 'numeric' })) };
}
/** The same place one period later (1) or earlier (-1); a month starts at its first day. */
export function shifted(span: Span, day: string, step: number): string {
  if (span !== 'month') return daysLater(day, step * (span === 'week' ? 7 : 1));
  const date = new Date(`${day.slice(0, 7)}-01T12:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + step);
  return date.toISOString().slice(0, 10);
}
/** The items of each day under its heading, in the order they come: one list, drawn as it is scrolled. */
export type Dated<T> = { id: string; day: string; item?: undefined } | { id: string; day: string; item: T };
export function byDay<T extends { id: string }>(items: readonly T[], dayOf: (item: T) => string): Dated<T>[] {
  const rows: Dated<T>[] = [];
  for (const item of items) {
    const day = dayOf(item);
    if (rows.at(-1)?.day !== day) rows.push({ id: `day-${day}`, day });
    rows.push({ id: item.id, day, item });
  }
  return rows;
}
