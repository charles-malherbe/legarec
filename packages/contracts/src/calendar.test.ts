import { describe, expect, it } from 'vitest';
import { agendaCalendar, calendarFileName, parisInstant, type CalendarEvent } from './calendar';

const NOW = new Date('2026-12-13T10:51:00.000Z');
const ORIGIN = 'https://espace.legarec.fr';
const CASE = '01a22c9a-5bca-726f-a27e-7cfda77c1c46';
const event = (fields: Partial<CalendarEvent> = {}): CalendarEvent => ({
  id: '0193a5b0-1111-7000-8000-000000000001',
  day: '2026-12-14',
  time: '10:00',
  type: 'CALL',
  reference: 'LGR-2026-00042',
  caseId: CASE,
  ...fields,
});
const unfold = (file: string) => file.replace(/\r\n /gu, '');

describe('the agenda for a calendar (« Exporter l’agenda », 13/12/2026)', () => {
  it('writes an iCalendar file: CRLF, one event per reminder, at its hour of Paris, a quarter of an hour long', () => {
    const file = agendaCalendar([event()], { origin: ORIGIN, now: NOW });
    expect(file.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(file.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(file.replace(/\r\n/gu, '')).not.toMatch(/[\r\n]/u);
    const lines = unfold(file).split('\r\n');
    expect(lines).toEqual(
      expect.arrayContaining([
        'UID:0193a5b0-1111-7000-8000-000000000001@legarec.fr',
        'DTSTAMP:20261213T105100Z',
        // 10:00 in Paris, in winter: 09:00 UTC.
        'DTSTART:20261214T090000Z',
        'DTEND:20261214T091500Z',
        'SUMMARY:Appel · LGR-2026-00042',
        `DESCRIPTION:Relance prévue dans Legarec. Le dossier : ${ORIGIN}/debiteurs/${CASE}`,
        `URL:${ORIGIN}/debiteurs/${CASE}`,
      ]),
    );
  });

  it('keeps a reminder without an hour, and an installment, on their whole day, leaving the hours free', () => {
    const file = unfold(
      agendaCalendar([event({ id: `installment:${CASE}`, time: null, type: 'INSTALLMENT', day: '2026-12-31' })], { origin: ORIGIN, now: NOW }),
    );
    expect(file).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\nTRANSP:TRANSPARENT');
    expect(file).toContain(`UID:installment-${CASE}@legarec.fr`);
    expect(file).toContain('SUMMARY:Échéance · LGR-2026-00042');
  });

  it('takes the hour of Paris in summer and in winter, and across the changes of hour', () => {
    expect(parisInstant('2026-07-01', '10:00').toISOString()).toBe('2026-07-01T08:00:00.000Z');
    expect(parisInstant('2026-12-01', '10:00').toISOString()).toBe('2026-12-01T09:00:00.000Z');
    // The last Sunday of March: summer from 03:00; of October: winter from 03:00.
    expect(parisInstant('2026-03-29', '10:00').toISOString()).toBe('2026-03-29T08:00:00.000Z');
    expect(parisInstant('2026-10-25', '10:00').toISOString()).toBe('2026-10-25T09:00:00.000Z');
    // An hour that does not exist (skipped in March) is taken in winter time.
    expect(parisInstant('2026-03-29', '02:30').toISOString()).toBe('2026-03-29T01:30:00.000Z');
  });

  it('escapes what RFC 5545 reads, and folds every line at 75 octets without cutting a character', () => {
    const file = agendaCalendar([event({ reference: 'LGR;2026,0042\\x' }), event({ reference: 'É'.repeat(60) })], { origin: ORIGIN, now: NOW });
    expect(unfold(file)).toContain('SUMMARY:Appel · LGR\\;2026\\,0042\\\\x');
    for (const line of file.split('\r\n')) expect(new TextEncoder().encode(line).length).toBeLessThanOrEqual(75);
    expect(unfold(file)).toContain(`SUMMARY:Appel · ${'É'.repeat(60)}`);
    expect(file).not.toContain('�');
  });

  it('is an empty calendar without any reminder, under a neutral name', () => {
    expect(agendaCalendar([], { origin: ORIGIN, now: NOW })).not.toContain('BEGIN:VEVENT');
    expect(calendarFileName('2026-12-13')).toBe('agenda-relances-2026-12-13.ics');
  });
});
