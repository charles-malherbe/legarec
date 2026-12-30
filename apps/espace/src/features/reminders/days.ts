/** The days of the agenda, as « 2026-11-21 »: no hour nor time zone moves them. */
export const VIEWS = {
  month: ['Mois', 'dayGridMonth'],
  week: ['Semaine', 'timeGridWeek'],
  day: ['Jour', 'timeGridDay'],
  list: ['Liste', 'listMonth'],
} as const;
export type View = keyof typeof VIEWS;
/** Week and day are drawn by the hour; month and list by the day. */
export const hourly = (view: View) => view === 'week' || view === 'day';

export const fr = (iso: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...options }).format(new Date(`${iso}T00:00:00Z`));
export const frShort = (iso: string) => fr(iso, { day: '2-digit', month: '2-digit', year: 'numeric' });
export const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const moved = (iso: string, change: (date: Date) => void) => {
  const date = new Date(`${iso}T00:00:00Z`);
  change(date);
  return date.toISOString().slice(0, 10);
};
export const addDays = (iso: string, days: number) => moved(iso, (date) => date.setUTCDate(date.getUTCDate() + days));
/** The same day of another month, or its last one: 31 January leads to 28 February. */
export const addMonths = (iso: string, months: number) => {
  const first = moved(`${iso.slice(0, 7)}-01`, (date) => date.setUTCMonth(date.getUTCMonth() + months));
  const last = addDays(
    moved(first, (date) => date.setUTCMonth(date.getUTCMonth() + 1)),
    -1,
  );
  return `${first.slice(0, 7)}-${iso.slice(8) > last.slice(8) ? last.slice(8) : iso.slice(8)}`;
};
export const weekOf = (iso: string) => {
  const start = addDays(iso, -((new Date(`${iso}T00:00:00Z`).getUTCDay() + 6) % 7));
  return [start, addDays(start, 6)] as const;
};
/** The number of the week (ISO 8601): that of its Thursday. */
export const weekNumber = (iso: string) => {
  const thursday = addDays(weekOf(iso)[0], 3);
  const first = `${thursday.slice(0, 4)}-01-01`;
  return Math.floor((Date.parse(thursday) - Date.parse(first)) / (7 * 86_400_000)) + 1;
};

/** What the calendar shows around a day: its bounds, its name, and the way to the one before and the one after. */
export function periodOf(view: View, day: string) {
  if (view === 'day')
    return {
      from: day,
      to: day,
      label: capital(fr(day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })),
      go: (step: number) => addDays(day, step),
      prevLabel: 'Jour précédent',
      nextLabel: 'Jour suivant',
    };
  if (view === 'week') {
    const [from, to] = weekOf(day);
    const start = fr(from, {
      day: 'numeric',
      ...(from.slice(0, 7) !== to.slice(0, 7) && { month: 'short' }),
      ...(from.slice(0, 4) !== to.slice(0, 4) && { year: 'numeric' }),
    });
    return {
      from,
      to,
      label: `${start} – ${fr(to, { day: 'numeric', month: 'short', year: 'numeric' })}`,
      go: (step: number) => addDays(day, 7 * step),
      prevLabel: 'Semaine précédente',
      nextLabel: 'Semaine suivante',
    };
  }
  const from = `${day.slice(0, 7)}-01`;
  return {
    from,
    to: addDays(addMonths(from, 1), -1),
    label: capital(fr(from, { month: 'long', year: 'numeric' })),
    go: (step: number) => addMonths(day, step),
    prevLabel: 'Mois précédent',
    nextLabel: 'Mois suivant',
  };
}
