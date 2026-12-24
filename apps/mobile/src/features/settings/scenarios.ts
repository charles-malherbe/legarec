import { newReminderScenario, type ReminderScenario, type ScenarioChannel } from '@legarec/contracts';

export const AUDIENCES: Record<ReminderScenario['audience'], string> = { BUSINESS: 'Professionnels', CONSUMER: 'Particuliers' };
export interface DraftStep {
  key: number;
  day: string;
  channel: ScenarioChannel;
  title: string;
  active: boolean;
}
export interface ScenarioDraft {
  /** Null for a new one, or a copy. */
  id: string | null;
  version: number;
  builtIn: boolean;
  name: string;
  audience: ReminderScenario['audience'];
  steps: DraftStep[];
}
let keys = 0;
export const stepOf = (step?: ReminderScenario['steps'][number]): DraftStep => ({
  key: ++keys,
  day: step ? String(step.day) : '',
  channel: step?.channel ?? 'EMAIL',
  title: step?.title ?? '',
  active: step?.active ?? true,
});
export function draftOf(item: ReminderScenario | null, copy = false): ScenarioDraft {
  const kept = item && !copy ? item : null;
  return {
    id: kept?.id ?? null,
    version: kept?.version ?? 0,
    builtIn: Boolean(kept?.builtIn),
    name: item ? (copy ? `Copie de ${item.name}`.slice(0, 60) : item.name) : '',
    audience: item?.audience ?? 'BUSINESS',
    steps: item ? item.steps.map(stepOf) : [stepOf()],
  };
}
/** « 7 », « −3 », « +21 »: the day typed, a minus sign as well as a hyphen; anything else is no number. */
export function dayValue(text: string): number {
  const typed = text.trim().replace('−', '-').replace(/^\+/u, '');
  return /^-?\d+$/u.test(typed) ? Number(typed) : Number.NaN;
}
/** What is sent, or what is wrong: by field, a step's under `key.field`. */
export function checkedScenario(draft: ScenarioDraft) {
  const parsed = newReminderScenario.safeParse({
    name: draft.name,
    audience: draft.audience,
    steps: draft.steps.map(({ day, channel, title, active }) => ({ day: dayValue(day), channel, title, active })),
  });
  if (parsed.success) return { body: parsed.data, problems: {} };
  const problems: Record<string, string> = {};
  for (const { path, message } of parsed.error.issues) {
    const [field, index, part] = path;
    const where = field === 'steps' && typeof index === 'number' ? `${draft.steps[index]?.key}.${String(part ?? 'steps')}` : String(field ?? 'form');
    problems[where] ??= message;
  }
  return { body: null, problems };
}
const plural = (count: number, one: string, many: string) => `${count} ${count > 1 ? many : one}`;
export function summaryOf({ steps, uses }: ReminderScenario): string {
  const text = `${plural(steps.filter((step) => step.active).length, 'étape active', 'étapes actives')} sur ${steps.length}`;
  return uses ? `${text} · suivi par ${plural(uses, 'mandat ou dossier ouvert', 'mandats ou dossiers ouverts')}` : text;
}
