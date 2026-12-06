const TIME_ZONE = 'Europe/Paris';
/** A value still between brackets (`[SIREN]`, `[DATE]`): nothing that carries it leaves for anyone. */
export const PLACEHOLDER = /\[[A-ZÀ-ÖØ-Þ][^[\]]{2,}\]/u;
export const formatDate = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: TIME_ZONE }).format(new Date(iso));
export const formatDateTime = (iso: string) =>
  new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: TIME_ZONE }).format(new Date(iso));
export const formatSiret = (value: string) => value.replace(/\s/g, '').replace(/^(\d{3})(\d{3})(\d{3})(\d{5})$/, '$1 $2 $3 $4');
export const formatSiren = (value: string) => value.replace(/\s/g, '').replace(/^(\d{3})(\d{3})(\d{3})$/, '$1 $2 $3');
/** `24 novembre 2026`, in the Paris time zone. */
export const formatLongDate = (date: Date) => new Intl.DateTimeFormat('fr-FR', { dateStyle: 'long', timeZone: 'Europe/Paris' }).format(date);
/** `2026-11-25`: the day in Paris, whatever the time zone of the machine. */
export const todayInParis = (now: Date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: TIME_ZONE }).format(now);
