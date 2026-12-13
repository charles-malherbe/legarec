import { z } from 'zod';
import { scenarioCode } from './creditors';
import { atMost } from './limits';

/**
 * Reminder scenarios of the firm (request of the user, 13/12/2026: « créer nos propres scénarios de relance »): the two of
 * the catalogue and those the firm creates in Paramètres › Scénarios de relance. Nothing leaves by itself (question 216):
 * the steps are a plan, shown on each case and followed by the team.
 */
export const scenarioChannel = z.enum(['EMAIL', 'SMS', 'CALL', 'LETTER', 'REGISTERED_LETTER']);
export type ScenarioChannel = z.infer<typeof scenarioChannel>;
export const SCENARIO_CHANNEL_LABELS: Record<ScenarioChannel, string> = {
  EMAIL: 'E-mail',
  SMS: 'SMS',
  CALL: 'Appel',
  LETTER: 'Courrier',
  REGISTERED_LETTER: 'LRAR',
};
/** From thirty days before the due date to a year after it. */
export const SCENARIO_DAY_MIN = -30;
export const SCENARIO_DAY_MAX = 365;
export const SCENARIO_STEPS_MAX = 12;
export const SCENARIO_NAME_MAX = 60;
export const SCENARIO_TITLE_MAX = 80;
/** Created by the firm, hidden ones included: a list one reads at a glance. */
export const SCENARIOS_MAX = 30;

const days = { error: `Un nombre de jours de J${SCENARIO_DAY_MIN} à J+${SCENARIO_DAY_MAX}.` };
const oneLine = (max: number, error: string) =>
  z
    .string()
    .trim()
    .min(1, { error })
    .max(max, atMost(max))
    .regex(/^\P{Cc}*$/u, { error: 'Retirez les caractères invisibles.' });

export const scenarioStep = z.object({
  /** Days from the due date of the oldest invoice not paid: −3, 7, 21… */
  day: z.number(days).int(days).min(SCENARIO_DAY_MIN, days).max(SCENARIO_DAY_MAX, days),
  channel: scenarioChannel,
  title: oneLine(SCENARIO_TITLE_MAX, 'Indiquez l’intitulé de l’étape.'),
  active: z.boolean(),
});
export type ScenarioStep = z.infer<typeof scenarioStep>;
export const scenarioSteps = z
  .array(scenarioStep)
  .min(1, { error: 'Ajoutez au moins une étape.' })
  .max(SCENARIO_STEPS_MAX, { error: `${SCENARIO_STEPS_MAX} étapes au plus.` });

export const reminderScenario = z.object({
  id: z.string(),
  /** One of the two of the catalogue: its name and its clientele are fixed, and it is never hidden. */
  builtIn: z.boolean(),
  name: z.string(),
  /** The clientele it is written for: what the mandate and the case keep as their scenario code. */
  audience: scenarioCode,
  /** In the order of their day. */
  steps: z.array(scenarioStep),
  /** No longer offered for a new mandate or case; those that follow it keep it. */
  hidden: z.boolean(),
  version: z.number().int(),
  /** Mandates in force or to come, and open cases, that follow it. */
  uses: z.number().int(),
});
export type ReminderScenario = z.infer<typeof reminderScenario>;
export const reminderScenarios = z.object({
  items: z.array(reminderScenario),
  /** The Director, or the holder of the administrative delegation (Paramètres du cabinet). */
  canEdit: z.boolean(),
});
export type ReminderScenarios = z.infer<typeof reminderScenarios>;

export const newReminderScenario = z.object({
  name: oneLine(SCENARIO_NAME_MAX, 'Indiquez le nom du scénario.'),
  audience: scenarioCode,
  steps: scenarioSteps,
});
export const changedReminderScenario = newReminderScenario.extend({ version: z.number().int().positive().max(1_000_000) });
export const reminderScenarioVisibility = z.object({ version: z.number().int().positive().max(1_000_000), hidden: z.boolean() });
export const reminderScenarioCreated = z.object({ id: z.string() });

/** The steps in the order of their day; for two steps on the same day, the order they were typed in. */
export const sortedSteps = <T extends { day: number }>(steps: readonly T[]): T[] =>
  steps
    .map((step, index) => ({ step, index }))
    .sort((a, b) => a.step.day - b.step.day || a.index - b.index)
    .map(({ step }) => step);

/** « J−3 » (minus sign), « J+7 », « J0 ». */
export const scenarioDay = (day: number) => (day < 0 ? `J−${-day}` : day === 0 ? 'J0' : `J+${day}`);
