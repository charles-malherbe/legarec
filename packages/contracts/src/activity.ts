import { z } from 'zod';
import { publicHolidays } from './contactHours';

/** The months of activity shown: whole weeks, the one of today included (11/12/2026). */
export const ACTIVITY_WEEKS = 26;
export const ACTIVITY_LABELS = { calls: 'Appels', reminders: 'Relances', messages: 'Messages', payments: 'Paiements enregistrés' } as const;
export type ActivityKind = keyof typeof ACTIVITY_LABELS;
export const GOAL_LABELS = { calls: 'Appels', promises: 'Promesses tenues', cashed: 'Encaissements' } as const;

const count = z.number().int().nonnegative();
export const activityGoal = z.object({
  id: z.enum(['calls', 'promises', 'cashed']),
  /** Calls or promises; cents for what was cashed. */
  done: count,
  goal: z.number().int().positive(),
  /** Never beyond 100. */
  percent: count.max(100),
});
/**
 * What a collaborator did, day by day, and how far their goals are reached: what PostgreSQL lets the reader see of it. A
 * day without anything is left out; a goal nobody set, and the promises when none was due, are too.
 */
export const memberActivity = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  days: z.array(z.object({ day: z.iso.date(), calls: count, reminders: count, messages: count, payments: count })),
  goals: z.array(activityGoal),
});
export type MemberActivity = z.infer<typeof memberActivity>;
export type ActivityGoal = z.infer<typeof activityGoal>;

const at = (day: string) => Date.parse(`${day}T12:00:00Z`);
const shifted = (day: string, by: number) => new Date(at(day) + by * 86_400_000).toISOString().slice(0, 10);
/** The Monday the activity starts from. */
export function activityStart(today: string): string {
  const monday = shifted(today, -((new Date(at(today)).getUTCDay() + 6) % 7));
  return shifted(monday, -(ACTIVITY_WEEKS - 1) * 7);
}
/** Monday to Friday, out of the public holidays, from the first of the month to that day, which counts. */
export function workedDays(today: string): number {
  const closed = publicHolidays(Number(today.slice(0, 4)));
  let days = 0;
  for (let day = `${today.slice(0, 7)}-01`; day <= today; day = shifted(day, 1)) {
    const weekday = new Date(at(day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6 && !closed.has(day)) days += 1;
  }
  return days;
}
/** Nothing without a goal. */
export function reached(id: ActivityGoal['id'], done: number, goal: number): ActivityGoal[] {
  return goal > 0 ? [{ id, done, goal, percent: Math.min(100, Math.round((done / goal) * 100)) }] : [];
}
