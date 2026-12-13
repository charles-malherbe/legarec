import { REMINDER_LABELS, type ReminderType } from './collection';

/** One reminder of the agenda, as it leaves for a calendar: the reference of its case, never the name of the debtor. */
export interface CalendarEvent {
  /** A UUID of ours, or `installment:<UUID>`: the same reminder keeps the same event from one export to the next. */
  id: string;
  /** `2026-12-14`, in Paris. */
  day: string;
  /** `10:00`, in Paris; none for the whole day. */
  time: string | null;
  type: ReminderType;
  /** The reference of the case (`LGR-2026-00042`). */
  reference: string;
  caseId: string;
}

export const CALENDAR_TYPE = 'text/calendar; charset=utf-8';
/** A neutral name: the agenda and the day, never a name, a number or a code. */
export const calendarFileName = (day: string): string => `agenda-relances-${day}.ics`;

/** A planned call or letter, at its hour: a quarter of an hour in the calendar. */
const LENGTH_MS = 15 * 60_000;
/** Lines of RFC 5545: 75 octets at most, then continued after a space. */
const OCTETS = 75;
const encoder = new TextEncoder();

/** A text value of RFC 5545: backslash, semicolon and comma escaped, a line break written `\n`. */
const text = (value: string) => value.replace(/[\\;,]/gu, (sign) => `\\${sign}`).replace(/\r\n|\r|\n/gu, '\\n');

/** A line cut every 75 octets, never inside a character (RFC 5545, 3.1). */
function fold(line: string): string {
  const parts: string[] = [];
  let [current, size] = ['', 0];
  for (const character of line) {
    const octets = encoder.encode(character).length;
    // The first line holds 75 octets; the next ones 74, after their space.
    if (size + octets > (parts.length === 0 ? OCTETS : OCTETS - 1)) {
      parts.push(current);
      [current, size] = ['', 0];
    }
    current += character;
    size += octets;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/** `20261214T090000Z` */
const instant = (date: Date) => date.toISOString().slice(0, 19).replace(/[-:]/gu, '') + 'Z';
const compact = (day: string) => day.replaceAll('-', '');
const nextDay = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const PARIS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Paris',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});
/** `2026-12-14 10:00`: the day and the hour of Paris at that instant. */
const inParis = (date: Date) => {
  const part = Object.fromEntries(PARIS.formatToParts(date).map(({ type, value }) => [type, value]));
  return `${part.year}-${part.month}-${part.day} ${part.hour}:${part.minute}`;
};

/**
 * The instant of an hour of Paris on that day, in winter (UTC+1) as in summer (UTC+2). An hour that the change of
 * March skips is taken in winter time.
 */
export function parisInstant(day: string, time: string): Date {
  const [summer, winter] = [2, 1].map((hours) => new Date(Date.parse(`${day}T${time}:00Z`) - hours * 3_600_000)) as [Date, Date];
  return [summer, winter].find((at) => inParis(at) === `${day} ${time}`) ?? winter;
}

/**
 * « Exporter l'agenda » (13/12/2026): an iCalendar file of the reminders, read by Outlook, Google Agenda or Calendrier.
 * Each event names the kind of reminder and the reference of its case, and links to the case in the staff portal: no
 * name, no title typed, no amount, nothing that would tell a calendar service who owes what.
 */
export function agendaCalendar(events: readonly CalendarEvent[], { origin, now = new Date() }: { origin: string; now?: Date }): string {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Legarec//Agenda des relances//FR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Relances Legarec',
    'X-WR-TIMEZONE:Europe/Paris',
  ];
  for (const event of events) {
    const link = `${origin}/debiteurs/${event.caseId}`;
    lines.push('BEGIN:VEVENT', `UID:${event.id.replace(':', '-')}@legarec.fr`, `DTSTAMP:${instant(now)}`);
    if (event.time) {
      const start = parisInstant(event.day, event.time);
      lines.push(`DTSTART:${instant(start)}`, `DTEND:${instant(new Date(start.getTime() + LENGTH_MS))}`);
    } else {
      // A whole day, that keeps the hours of the calendar free.
      lines.push(`DTSTART;VALUE=DATE:${compact(event.day)}`, `DTEND;VALUE=DATE:${compact(nextDay(event.day))}`, 'TRANSP:TRANSPARENT');
    }
    lines.push(
      `SUMMARY:${text(`${REMINDER_LABELS[event.type]} · ${event.reference}`)}`,
      `DESCRIPTION:${text(`Relance prévue dans Legarec. Le dossier : ${link}`)}`,
      `URL:${link}`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(fold).join('\r\n')}\r\n`;
}
