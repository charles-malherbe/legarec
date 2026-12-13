import {
  changedReminderScenario,
  newReminderScenario,
  reminderScenarioVisibility,
  SCENARIO_LABELS,
  SCENARIOS_MAX,
  sortedSteps,
  type ReminderScenario,
  type ScenarioStep,
  type Session,
} from '@legarec/contracts';
import { http, HttpResponse } from 'msw';
import { audit } from '../audit';
import { done, guarded, notFound } from '../http';
import { administersTeam } from './steering';

/** The steps of the two scenarios of the catalogue, as the migration of 13/12/2026 wrote them. */
const CATALOGUE_STEPS: ScenarioStep[] = [
  { day: -3, channel: 'EMAIL', title: 'Rappel avant échéance', active: true },
  { day: 7, channel: 'EMAIL', title: 'Relance n°1, rappel amiable', active: true },
  { day: 21, channel: 'SMS', title: 'Relance SMS', active: true },
  { day: 30, channel: 'EMAIL', title: 'Relance n°2, relance ferme', active: true },
  { day: 45, channel: 'CALL', title: 'Appel du gestionnaire', active: true },
  { day: 60, channel: 'REGISTERED_LETTER', title: 'Mise en demeure', active: false },
];
type Stored = Omit<ReminderScenario, 'uses'>;
const catalogue = (): Stored[] => [
  { id: 'scenario-business', builtIn: true, name: SCENARIO_LABELS.BUSINESS, audience: 'BUSINESS', steps: CATALOGUE_STEPS, hidden: false, version: 1 },
  { id: 'scenario-consumer', builtIn: true, name: SCENARIO_LABELS.CONSUMER, audience: 'CONSUMER', steps: CATALOGUE_STEPS, hidden: false, version: 1 },
];
/** Mandates and cases of the demonstration that follow the two of the catalogue. */
const DEMO_USES: Record<string, number> = { 'scenario-business': 18, 'scenario-consumer': 4 };
let stored = catalogue();
let drawn = 0;
export const resetScenarios = () => {
  stored = catalogue();
  drawn = 0;
};
/** The name of the scenario a mandate or a case follows, as the API gives it. */
export const scenarioName = (code: ReminderScenario['audience'], scenarioId: string | null | undefined) =>
  stored.find((item) => item.id === scenarioId)?.name ?? SCENARIO_LABELS[code];

type Info = { request: Request; params: Record<string, unknown> };
const staff = (session: Session) => session.role !== 'CREDITOR';
const conflict = (code: string) => HttpResponse.json({ code }, { status: 409 });
const refused = (code = 'INVALID') => HttpResponse.json({ code }, { status: 422 });
const taken = (name: string, id = '') => stored.some((item) => item.id !== id && item.name.toLocaleLowerCase('fr-FR') === name.toLocaleLowerCase('fr-FR'));

/** As the API (13/12/2026): read by the team; written by the Director or the holder of the administrative delegation. */
export const scenarioHandlers = [
  http.get(
    '/api/reminder-scenarios',
    guarded(staff, (_info: Info, session) =>
      HttpResponse.json({
        items: stored.map((item) => ({ ...item, uses: DEMO_USES[item.id] ?? 0 })),
        canEdit: administersTeam(session),
      }),
    ),
  ),
  http.post(
    '/api/reminder-scenarios',
    guarded(administersTeam, async ({ request }: Info, session) => {
      const parsed = newReminderScenario.safeParse(await request.json());
      if (!parsed.success) return refused();
      if (stored.filter((item) => !item.builtIn).length >= SCENARIOS_MAX) return conflict('SCENARIOS_FULL');
      if (taken(parsed.data.name)) return conflict('SCENARIO_NAME_TAKEN');
      const id = `scenario-${(++drawn).toString(16).padStart(8, '0')}`;
      stored.push({ id, builtIn: false, ...parsed.data, steps: sortedSteps(parsed.data.steps), hidden: false, version: 1 });
      audit(session, 'Scénario de relance créé');
      return HttpResponse.json({ id });
    }),
  ),
  http.put(
    '/api/reminder-scenarios/:id',
    guarded(administersTeam, async ({ request, params }: Info, session) => {
      const found = stored.find((item) => item.id === params.id);
      if (!found) return notFound();
      const parsed = changedReminderScenario.safeParse(await request.json());
      if (!parsed.success) return refused();
      const { version, ...wanted } = parsed.data;
      if (found.builtIn && (wanted.name !== found.name || wanted.audience !== found.audience)) return refused('SCENARIO_FIXED');
      if (version !== found.version) return conflict('CHANGED');
      if (taken(wanted.name, found.id)) return conflict('SCENARIO_NAME_TAKEN');
      Object.assign(found, wanted, { steps: sortedSteps(wanted.steps), version: found.version + 1 });
      audit(session, 'Scénario de relance modifié');
      return done();
    }),
  ),
  http.put(
    '/api/reminder-scenarios/:id/visibility',
    guarded(administersTeam, async ({ request, params }: Info, session) => {
      const found = stored.find((item) => item.id === params.id);
      if (!found) return notFound();
      const parsed = reminderScenarioVisibility.safeParse(await request.json());
      if (!parsed.success) return refused();
      if (found.builtIn) return refused('SCENARIO_FIXED');
      if (parsed.data.version !== found.version) return conflict('CHANGED');
      if (found.hidden !== parsed.data.hidden) audit(session, parsed.data.hidden ? 'Scénario de relance masqué' : 'Scénario de relance réaffiché');
      Object.assign(found, { hidden: parsed.data.hidden, version: found.version + 1 });
      return done();
    }),
  ),
];
