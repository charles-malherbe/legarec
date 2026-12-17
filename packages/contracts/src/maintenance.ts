/**
 * Mode maintenance (12/12/2026; scheduled, 17/12/2026), Paramètres techniques › Maintenance. What the settings hold, how
 * they are checked, and what they mean at a given moment: the same reading for the screen, the simulations and the API,
 * which computes the state from the dates at each request (no task starts or ends it).
 */

/** The fields of the section, by their id in the catalogue. */
export const MAINTENANCE_FIELDS = ['enabled', 'startsAt', 'endsAt', 'autoEnd', 'notice', 'message'] as const;
/** « Prévenir les utilisateurs »: how long before a scheduled start the screens show their banner. */
export const MAINTENANCE_NOTICE_OPTIONS = ['1 h avant', '4 h avant', '24 h avant', '48 h avant'];
export const MAINTENANCE_NOTICE_DEFAULT = '24 h avant';
/** « Message affiché »: plain text, this long at most. */
export const MAINTENANCE_MESSAGE_MAX = 300;
/** A start at most this many days ahead, and a return at most this many days after the start (or after now). */
export const MAINTENANCE_MAX_DAYS = 7;
const DAY_MS = 86_400_000;

export interface MaintenanceSettings {
  enabled: boolean;
  /** « Début programmé », an instant in ISO 8601, or empty. */
  startsAt: string;
  /** « Retour prévu », an instant in ISO 8601 (or « 13/12/2026 14:30 » typed before 17/12/2026), or empty. */
  endsAt: string;
  /** « Fin automatique »: back to normal at « Retour prévu ». */
  autoEnd: boolean;
  notice: string;
  message: string;
}
export const MAINTENANCE_DEFAULTS: MaintenanceSettings = {
  enabled: false,
  startsAt: '',
  endsAt: '',
  autoEnd: true,
  notice: MAINTENANCE_NOTICE_DEFAULT,
  message: '',
};

/** The offset of Paris at that moment (one or two hours), read from the time zone data of the system. */
function parisOffset(at: number): number {
  const name =
    new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', timeZoneName: 'longOffset' }).formatToParts(at).find((part) => part.type === 'timeZoneName')
      ?.value ?? 'GMT+01:00';
  const parts = /GMT([+-])(\d{2}):(\d{2})/u.exec(name);
  return parts ? (parts[1] === '-' ? -1 : 1) * (Number(parts[2]) * 60 + Number(parts[3])) * 60_000 : 3_600_000;
}

/** A date and a time on the clocks of Paris, as an instant; null when that day does not exist. */
export function fromParisTime(year: number, month: number, day: number, hour: number, minute: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
  const guess = Date.UTC(year, month - 1, day, hour, minute);
  // 31/02 does not exist: Date.UTC would have moved it to March.
  if (new Date(guess).getUTCDate() !== day) return null;
  return new Date(guess - parisOffset(guess - parisOffset(guess)));
}

/** « 2026-12-18 22:00:00 »: the instant on the clocks of Paris, as the calendar of the screens reads it. */
export function parisWallTime(at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Europe/Paris',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

/** « 2026-12-18 22:00 » or « 2026-12-18 22:00:00 » on the clocks of Paris, as an instant; null otherwise. */
export function fromParisWallTime(text: string): Date | null {
  const found = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2})?$/u.exec(text.trim());
  if (!found) return null;
  const [year, month, day, hour, minute] = found.slice(1).map(Number) as [number, number, number, number, number];
  return fromParisTime(year, month, day, hour, minute);
}

const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/u;
/**
 * A date of the maintenance as an instant; null when it is not one. An instant in ISO 8601 (picked in the calendar since
 * 17/12/2026), or « 13/12/2026 14:30 » in Paris time, as « Retour prévu » was typed from 13/12/2026.
 */
export function maintenanceInstant(text: string): Date | null {
  const trimmed = text.trim();
  if (ISO.test(trimmed)) {
    const at = Date.parse(trimmed);
    return Number.isNaN(at) ? null : new Date(at);
  }
  const found = /^(\d{2})\/(\d{2})\/(\d{4})\s+(\d{1,2})[:h](\d{2})$/u.exec(trimmed);
  if (!found) return null;
  const [day, month, year, hour, minute] = found.slice(1).map(Number) as [number, number, number, number, number];
  return fromParisTime(year, month, day, hour, minute);
}

/** Hours of « Prévenir les utilisateurs »; 24 for a value that is not in the list. */
export function noticeHours(notice: string): number {
  const found = /^(\d{1,2}) h avant$/u.exec(notice);
  return found && MAINTENANCE_NOTICE_OPTIONS.includes(notice) ? Number(found[1]) : 24;
}

/** What the settings mean now. */
export interface MaintenanceState {
  /** Legarec is closed to all but the Directors and the Developers. */
  on: boolean;
  /** When it started, if it was scheduled; null otherwise. */
  startsAt: string | null;
  /** « Retour prévu », when it is set. */
  endsAt: string | null;
  /** « Message affiché », when it is set. */
  message: string | null;
  /** A scheduled start within the notice: the screens show their banner. */
  planned: { startsAt: string; endsAt: string | null } | null;
}

/**
 * On by the switch, or by « Début programmé » once it has come; off again at « Retour prévu » with « Fin automatique ».
 * A switch turned off ends the maintenance, whatever the dates (the API empties them, `settleMaintenance`).
 */
export function maintenanceState(settings: MaintenanceSettings, now = Date.now()): MaintenanceState {
  const start = settings.startsAt ? maintenanceInstant(settings.startsAt) : null;
  const end = settings.endsAt ? maintenanceInstant(settings.endsAt) : null;
  const ended = settings.autoEnd && end !== null && end.getTime() <= now;
  const started = start !== null && start.getTime() <= now;
  const on = !ended && (settings.enabled || started);
  const message = settings.message.trim() || null;
  const waiting = !on && !ended && start !== null && !started && start.getTime() - now <= noticeHours(settings.notice) * 3_600_000;
  return {
    on,
    startsAt: on && started ? start.toISOString() : null,
    endsAt: end ? end.toISOString() : null,
    message,
    planned: waiting ? { startsAt: start.toISOString(), endsAt: end ? end.toISOString() : null } : null,
  };
}

/**
 * The settings as they stand now, with nothing left over: an automatic end that has come empties the dates and turns the
 * switch off; a scheduled start that has come turns it on. With `turnedOff`, the switch has just been turned off: the
 * dates go with it, so that an old date never opens or closes Legarec again. Shown by the screen, written with a change.
 */
export function settleMaintenance(settings: MaintenanceSettings, now = Date.now(), turnedOff = false): MaintenanceSettings {
  const state = maintenanceState(settings, now);
  const end = settings.endsAt ? maintenanceInstant(settings.endsAt) : null;
  if (turnedOff || (settings.autoEnd && end !== null && end.getTime() <= now)) return { ...settings, enabled: false, startsAt: '', endsAt: '' };
  if (state.on && !settings.enabled) return { ...settings, enabled: true };
  return settings;
}

const HTML = /[<>]/u;
const LINK = /:\/\/|\bwww\.|\b[\w-]+\.(?:fr|com|net|org|eu|io|info|biz|be|ch)\b|@/iu;
/** What « Message affiché » may not hold: plain text, short, without a tag or a link. */
export function maintenanceMessageProblem(text: string): string | null {
  if (text.trim().length > MAINTENANCE_MESSAGE_MAX) return `Le message ne peut dépasser ${MAINTENANCE_MESSAGE_MAX} caractères.`;
  if (HTML.test(text)) return 'Le message ne peut contenir ni chevron ni balise.';
  if (LINK.test(text)) return 'Le message ne peut contenir ni lien ni adresse : le cabinet reste joignable par les boutons de la page.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/u.test(text)) return 'Le message tient sur une ligne, sans caractère spécial.';
  return null;
}

/**
 * What cannot be recorded among the changes of the section, by field: dates that exist, neither in the past, a start
 * within 7 days, a return after the start and within 7 days of it (or of now). `current` holds what is shown.
 */
export function maintenanceProblems(current: MaintenanceSettings, changes: Record<string, string | boolean>, now = Date.now()): Record<string, string> {
  const problems: Record<string, string> = {};
  const next = { ...current, ...changes } as MaintenanceSettings;
  const read = (id: 'startsAt' | 'endsAt') => {
    const text = String(next[id] ?? '');
    if (!text.trim()) return null;
    const at = maintenanceInstant(text);
    if (!at) problems[id] = 'Choisissez une date et une heure dans le calendrier.';
    return at;
  };
  const start = read('startsAt');
  const end = read('endsAt');
  const turningOn = (changes.enabled === true || (typeof changes.startsAt === 'string' && changes.startsAt.trim() !== '')) && changes.enabled !== false;
  if (start && 'startsAt' in changes) {
    if (start.getTime() <= now) problems.startsAt = 'Le début programmé est déjà passé : choisissez un moment à venir.';
    else if (start.getTime() - now > MAINTENANCE_MAX_DAYS * DAY_MS) problems.startsAt = `Choisissez un début dans les ${MAINTENANCE_MAX_DAYS} prochains jours.`;
  }
  if (end && ('endsAt' in changes || 'startsAt' in changes || turningOn) && !problems.endsAt) {
    const from = start && start.getTime() > now ? start.getTime() : now;
    if (end.getTime() <= now) problems.endsAt = 'Le retour prévu est déjà passé : choisissez un moment à venir.';
    else if (end.getTime() <= from) problems.endsAt = 'Le retour prévu doit suivre le début programmé.';
    else if (end.getTime() - from > MAINTENANCE_MAX_DAYS * DAY_MS)
      problems.endsAt = `Le retour prévu doit tomber dans les ${MAINTENANCE_MAX_DAYS} jours qui suivent le début.`;
  }
  if (typeof changes.message === 'string') {
    const problem = maintenanceMessageProblem(changes.message);
    if (problem) problems.message = problem;
  }
  return problems;
}

/** The settings of the section from its fields as they are shown (`value`, `checked`). */
export function maintenanceSettingsOf(fields: readonly { id: string; kind: string; value: string; checked: boolean }[]): MaintenanceSettings {
  const of = (id: string) => fields.find((field) => field.id === id);
  return {
    enabled: of('enabled')?.checked ?? MAINTENANCE_DEFAULTS.enabled,
    startsAt: of('startsAt')?.value ?? '',
    endsAt: of('endsAt')?.value ?? '',
    autoEnd: of('autoEnd')?.checked ?? MAINTENANCE_DEFAULTS.autoEnd,
    notice: of('notice')?.value ?? MAINTENANCE_DEFAULTS.notice,
    message: of('message')?.value ?? '',
  };
}

/** The settings from what the database holds (`app.maintenance_state()`): anything else is the default. */
export function maintenanceSettingsFrom(stored: unknown): MaintenanceSettings {
  const values = stored && typeof stored === 'object' ? (stored as Record<string, unknown>) : {};
  const text = (id: string, fallback: string) => (typeof values[id] === 'string' ? (values[id] as string) : fallback);
  const flag = (id: string, fallback: boolean) => (typeof values[id] === 'boolean' ? (values[id] as boolean) : fallback);
  return {
    enabled: flag('enabled', MAINTENANCE_DEFAULTS.enabled),
    startsAt: text('startsAt', ''),
    endsAt: text('endsAt', ''),
    autoEnd: flag('autoEnd', MAINTENANCE_DEFAULTS.autoEnd),
    notice: text('notice', MAINTENANCE_DEFAULTS.notice),
    message: text('message', '').slice(0, MAINTENANCE_MESSAGE_MAX),
  };
}

const clock = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });
const calendarDay = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' });
/** « aujourd’hui à 22 h 00 », « le 18/12/2026 à 22 h 00 »: a moment of the maintenance, in Paris time. */
export function maintenanceMoment(iso: string, now = Date.now()): string {
  const at = Date.parse(iso);
  const time = clock.format(at).replace(':', ' h ');
  return calendarDay.format(at) === calendarDay.format(now) ? `aujourd’hui à ${time}` : `le ${calendarDay.format(at)} à ${time}`;
}

type Field = { id: string; kind: string; value: string; checked: boolean };
/** The fields of the section with these settings in them. */
export function withMaintenanceSettings<T extends Field>(fields: readonly T[], settings: MaintenanceSettings): T[] {
  return fields.map((field) => {
    if (!Object.hasOwn(settings, field.id)) return field;
    const value = settings[field.id as keyof MaintenanceSettings];
    return typeof value === 'boolean' ? { ...field, checked: value } : { ...field, value };
  });
}

/** The section of the maintenance as it stands now (`settleMaintenance`): what the screen shows and what a change starts from. */
export function settledMaintenanceSection<T extends { blocks: { fields: Field[] }[] }>(section: T, now = Date.now()): T {
  const settled = settleMaintenance(maintenanceSettingsOf(section.blocks.flatMap((block) => block.fields)), now);
  return { ...section, blocks: section.blocks.map((block) => ({ ...block, fields: withMaintenanceSettings(block.fields, settled) })) };
}
