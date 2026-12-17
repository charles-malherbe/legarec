import { describe, expect, it } from 'vitest';
import {
  fromParisWallTime,
  MAINTENANCE_DEFAULTS,
  maintenanceInstant,
  maintenanceMessageProblem,
  maintenanceMoment,
  maintenanceProblems,
  maintenanceState,
  parisWallTime,
  settleMaintenance,
} from './maintenance';
import { maintenanceEnd, settingProblems, technicalGroups } from './settingsCatalogue';

const NOW = Date.parse('2026-12-17T10:00:00.000Z');
const HOUR = 3_600_000;
const at = (hours: number) => new Date(NOW + hours * HOUR).toISOString();
const settings = (values: Partial<typeof MAINTENANCE_DEFAULTS>) => ({ ...MAINTENANCE_DEFAULTS, ...values });

it('reads « Retour prévu » in Paris time, summer and winter, and refuses what is not a date', () => {
  expect(maintenanceEnd('13/12/2026 14:30')?.toISOString()).toBe('2026-12-13T13:30:00.000Z');
  expect(maintenanceEnd('01/07/2026 09h05')?.toISOString()).toBe('2026-07-01T07:05:00.000Z');
  expect(maintenanceEnd('31/02/2026 10:00')).toBeNull();
  expect(maintenanceEnd('demain')).toBeNull();
});

it('reads an instant picked in the calendar (17/12/2026), and the clocks of Paris both ways', () => {
  expect(maintenanceInstant('2026-12-18T21:00:00.000Z')?.toISOString()).toBe('2026-12-18T21:00:00.000Z');
  expect(maintenanceInstant('2026-12-18T22:00:00+01:00')?.toISOString()).toBe('2026-12-18T21:00:00.000Z');
  expect(maintenanceInstant('2026-12-18')).toBeNull();
  expect(parisWallTime(new Date('2026-12-18T21:00:00.000Z'))).toBe('2026-12-18 22:00:00');
  expect(parisWallTime(new Date('2026-07-01T07:05:00.000Z'))).toBe('2026-07-01 09:05:00');
  expect(fromParisWallTime('2026-12-18 22:00:00')?.toISOString()).toBe('2026-12-18T21:00:00.000Z');
  expect(fromParisWallTime('2026-07-01 09:05')?.toISOString()).toBe('2026-07-01T07:05:00.000Z');
  expect(maintenanceMoment('2026-12-17T21:00:00.000Z', NOW)).toBe('aujourd’hui à 22 h 00');
  expect(maintenanceMoment('2026-12-18T07:30:00.000Z', NOW)).toBe('le 18/12/2026 à 08 h 30');
});

describe('the state of the maintenance', () => {
  it('starts by itself at « Début programmé », warns the screens during the notice, and ends at « Retour prévu »', () => {
    const scheduled = settings({ startsAt: at(30), endsAt: at(34), notice: '24 h avant', message: '  Mise à jour annuelle.  ' });
    expect(maintenanceState(scheduled, NOW)).toEqual({ on: false, startsAt: null, endsAt: at(34), message: 'Mise à jour annuelle.', planned: null });
    expect(maintenanceState(scheduled, NOW + 7 * HOUR).planned).toEqual({ startsAt: at(30), endsAt: at(34) });
    expect(maintenanceState({ ...scheduled, notice: '48 h avant' }, NOW).planned).toEqual({ startsAt: at(30), endsAt: at(34) });
    expect(maintenanceState(scheduled, NOW + 30 * HOUR)).toMatchObject({ on: true, startsAt: at(30), planned: null });
    expect(maintenanceState(scheduled, NOW + 34 * HOUR)).toMatchObject({ on: false, planned: null });
    // Without « Fin automatique », it stays closed after the return said.
    expect(maintenanceState({ ...scheduled, autoEnd: false }, NOW + 40 * HOUR).on).toBe(true);
  });

  it('keeps the switch as before: on until turned off, or until its automatic end', () => {
    expect(maintenanceState(settings({ enabled: true }), NOW).on).toBe(true);
    expect(maintenanceState(settings({ enabled: true, endsAt: at(-1) }), NOW).on).toBe(false);
    expect(maintenanceState(settings({ enabled: true, endsAt: at(-1), autoEnd: false }), NOW).on).toBe(true);
    // A return typed before 17/12/2026 is still read.
    expect(maintenanceState(settings({ enabled: true, endsAt: '13/12/2026 14:30', autoEnd: false }), NOW).endsAt).toBe('2026-12-13T13:30:00.000Z');
  });

  it('leaves nothing behind: an end that has come empties the dates, a start that has come turns the switch on, turning it off empties them', () => {
    const started = settings({ startsAt: at(-1), endsAt: at(3) });
    expect(settleMaintenance(started, NOW)).toEqual({ ...started, enabled: true });
    expect(settleMaintenance(started, NOW + 3 * HOUR)).toEqual({ ...started, enabled: false, startsAt: '', endsAt: '' });
    expect(settleMaintenance({ ...started, enabled: false }, NOW, true)).toMatchObject({ enabled: false, startsAt: '', endsAt: '' });
    const quiet = settings({ startsAt: at(5) });
    expect(settleMaintenance(quiet, NOW)).toBe(quiet);
  });
});

describe('the checks of the section', () => {
  it('refuses a date in the past, a start beyond 7 days, a return before the start or more than 7 days after it', () => {
    const none = MAINTENANCE_DEFAULTS;
    expect(maintenanceProblems(none, { startsAt: at(-1) }, NOW)).toHaveProperty('startsAt');
    expect(maintenanceProblems(none, { startsAt: at(7 * 24 + 1) }, NOW)).toHaveProperty('startsAt');
    expect(maintenanceProblems(none, { startsAt: at(2), endsAt: at(1) }, NOW)).toEqual({ endsAt: 'Le retour prévu doit suivre le début programmé.' });
    expect(maintenanceProblems(none, { endsAt: at(-2) }, NOW)).toHaveProperty('endsAt');
    expect(maintenanceProblems(none, { startsAt: at(48), endsAt: at(48 + 7 * 24 + 1) }, NOW)).toHaveProperty('endsAt');
    expect(maintenanceProblems(none, { startsAt: at(48), endsAt: at(48 + 7 * 24) }, NOW)).toEqual({});
    expect(maintenanceProblems(none, { endsAt: 'demain' }, NOW)).toEqual({ endsAt: 'Choisissez une date et une heure dans le calendrier.' });
    // A return already set is checked again against a new start.
    expect(maintenanceProblems(settings({ endsAt: at(3) }), { startsAt: at(4) }, NOW)).toHaveProperty('endsAt');
    // Nothing changed in the dates: an old one is not held against another change.
    expect(maintenanceProblems(settings({ endsAt: '13/12/2026 14:30' }), { message: 'Merci.' }, NOW)).toEqual({});
    expect(maintenanceProblems(settings({ startsAt: at(1) }), { startsAt: '', endsAt: '' }, NOW)).toEqual({});
  });

  it('takes a short plain message, without a tag, a link or an address', () => {
    expect(maintenanceMessageProblem('Mise à jour de la base, merci de votre patience.')).toBeNull();
    for (const text of [
      '<b>urgent</b>',
      'Voir https://exemple.test',
      'Voir www.legarec.fr',
      'Voir legarec.fr',
      'Écrire à a@b.test',
      'x'.repeat(301),
      'deux\nlignes',
    ])
      expect(maintenanceMessageProblem(text), text).not.toBeNull();
  });

  it('is applied by settingProblems to the section of the catalogue, its notice chosen in the list', () => {
    const section = technicalGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'maintenance')!;
    const fields = section.blocks.flatMap((block) => block.fields);
    expect(fields.map((field) => field.id)).toEqual(['enabled', 'startsAt', 'endsAt', 'autoEnd', 'notice', 'message']);
    expect(fields.find((field) => field.id === 'notice')).toMatchObject({
      value: '24 h avant',
      options: ['1 h avant', '4 h avant', '24 h avant', '48 h avant'],
    });
    expect(fields.find((field) => field.id === 'autoEnd')?.checked).toBe(true);
    expect(settingProblems(section, { notice: '12 h avant' })).toEqual({ notice: 'Choisissez une valeur de la liste.' });
    expect(settingProblems(section, { message: '<script>' })).toHaveProperty('message');
    expect(settingProblems(section, { message: '' })).toEqual({});
    expect(settingProblems(section, { startsAt: '2020-01-01T00:00:00.000Z' })).toHaveProperty('startsAt');
    const soon = new Date(Date.now() + 2 * HOUR).toISOString();
    expect(settingProblems(section, { startsAt: soon, endsAt: new Date(Date.now() + 4 * HOUR).toISOString() })).toEqual({});
  });
});
