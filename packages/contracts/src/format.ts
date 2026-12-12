const TIME_ZONE = 'Europe/Paris';
/** A value still between brackets (`[SIREN]`, `[DATE]`): nothing that carries it leaves for anyone. */
export const PLACEHOLDER = /\[[A-ZÀ-ÖØ-Þ][^[\]]{2,}\]/u;
export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TIME_ZONE }).format(new Date(iso));
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(iso));
/** `14:32`, in the Paris time zone. */
export const formatTime = (iso: string) => new Intl.DateTimeFormat('fr-FR', { timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(iso));
export const formatSiret = (value: string) => value.replace(/\s/g, '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');
export const formatSiren = (value: string) => value.replace(/\s/g, '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
/** `24 novembre 2026`, in the Paris time zone. */
export const formatLongDate = (date: Date) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(date);
/** `2026-11-25`: the day in Paris, whatever the time zone of the machine. */
export const todayInParis = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TIME_ZONE }).format(now);
/** The months, as a sentence writes them. */
export const MONTH_NAMES = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'] as const;
/**
 * The month of a day (`2026-12-06`), or the one `shift` months after it (1) or before it (-1): « décembre 2026 »,
 * « janvier 2027 »; the name alone with `year: false`.
 */
export function monthText(day: string, shift = 0, { year = true }: { year?: boolean } = {}) {
  const first = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1 + shift, 1));
  const name = MONTH_NAMES[first.getUTCMonth()]!;
  return year ? `${name} ${first.getUTCFullYear()}` : name;
}
/** The day `days` after `day`, or before it below zero: `2026-12-13` for `2026-12-06` and 7. */
export const daysLater = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
