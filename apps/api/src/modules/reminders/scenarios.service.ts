import {
  administersOffice,
  SCENARIO_LABELS,
  SCENARIOS_MAX,
  scenarioStep,
  sortedSteps,
  type changedReminderScenario,
  type newReminderScenario,
  type ReminderScenario,
  type ReminderScenarios,
  type reminderScenarioVisibility,
  type ScenarioStep,
} from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { Audit } from '../../platform/audit/audit';
import { takenIndex } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { ApiError, conflict, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import type { StaffActor } from '../account/account.service';

type Code = ReminderScenario['audience'];
/** What a mandate or a case keeps of its scenario: the code of its clientele, and the scenario of the firm if any. */
export interface ScenarioChoice {
  scenario: Code;
  scenarioId: string | null;
}
/** As a form sends it: without a scenario of the firm, the one of the catalogue that the code names. */
export interface WantedScenario {
  scenario: Code;
  scenarioId?: string | null | undefined;
}
/** A scenario as the steps of a case read it. */
export interface FollowedScenario {
  name: string;
  steps: ScenarioStep[];
}

/** Whatever PostgreSQL kept: read again by the contracts, so that a step never reaches a screen unchecked. */
const STORED = z.array(scenarioStep);
const stepsOf = (value: unknown): ScenarioStep[] => {
  const parsed = STORED.safeParse(value);
  return parsed.success ? sortedSteps(parsed.data) : [];
};
const ORDER = [{ code: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }] as const;

/**
 * Reminder scenarios of the firm (13/12/2026): read by the team, written by the Director or the holder of the administrative
 * delegation (PostgreSQL checks it again). The two of the catalogue keep their name and clientele and are never hidden; none
 * is ever removed. Nothing leaves by itself (question 216).
 */
@Injectable()
export class ScenariosService {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  async list(actor: StaffActor): Promise<ReminderScenarios> {
    const { tx } = this.database;
    const today = new Date(`${dayOf(new Date())}T00:00:00Z`);
    const [rows, mandates, cases] = await Promise.all([
      tx.reminderScenario.findMany({
        orderBy: [...ORDER],
        select: { id: true, code: true, audience: true, name: true, steps: true, hidden: true, version: true },
      }),
      // In force or to come.
      tx.mandate.groupBy({ by: ['scenarioId', 'scenario'], where: { OR: [{ endsOn: null }, { endsOn: { gte: today } }] }, _count: { _all: true } }),
      // The open cases one reads, each counted for the scenario its card follows (`followed`): its own, else its mandate's,
      // else the one of the catalogue for professionals.
      tx.$queryRaw<{ scenario_id: string | null; code: Code; uses: number }[]>`
        SELECT CASE WHEN c.scenario_id IS NOT NULL THEN c.scenario_id WHEN c.scenario IS NULL THEN m.scenario_id END AS scenario_id,
          (CASE WHEN c.scenario_id IS NOT NULL OR c.scenario IS NOT NULL THEN c.scenario ELSE coalesce(m.scenario, 'BUSINESS') END)::text AS code,
          count(*)::int AS uses
        FROM cases c LEFT JOIN mandates m ON m.id = c.mandate_id
        WHERE c.closed_on IS NULL
        GROUP BY 1, 2`,
    ]);
    const groups = [
      ...mandates.map((group) => ({ scenarioId: group.scenarioId, code: group.scenario, uses: group._count._all })),
      ...cases.map((group) => ({ scenarioId: group.scenario_id, code: group.code, uses: group.uses })),
    ];
    const uses = (row: { id: string; code: Code | null }) =>
      groups
        .filter((group) => (row.code ? group.scenarioId === null && group.code === row.code : group.scenarioId === row.id))
        .reduce((sum, group) => sum + group.uses, 0);
    return {
      items: rows.map((row) => ({
        id: row.id,
        builtIn: row.code !== null,
        name: row.name,
        audience: row.audience,
        steps: stepsOf(row.steps),
        hidden: row.hidden,
        version: row.version,
        uses: uses(row),
      })),
      canEdit: administersOffice({ role: actor.role, activeDelegations: [...actor.delegations], userId: actor.userId }),
    };
  }

  async create(body: z.infer<typeof newReminderScenario>): Promise<{ id: string }> {
    const { tx } = this.database;
    await this.allowed(tx);
    if ((await tx.reminderScenario.count({ where: { code: null } })) >= SCENARIOS_MAX) throw conflict('SCENARIOS_FULL');
    const by = await this.author(tx);
    const id = await named(() =>
      tx.reminderScenario
        .create({
          data: {
            name: body.name,
            audience: body.audience,
            steps: sortedSteps(body.steps),
            createdBy: by.userId,
            updatedBy: by.userId,
            onBehalfOfId: by.behalf,
          },
          select: { id: true },
        })
        .then((row) => row.id),
    );
    await this.audit.log({ action: 'REMINDER_SCENARIO_CREATED', entity: { type: 'reminder_scenario', id } });
    return { id };
  }

  /** Its steps, and for one of the firm its name and clientele: 409 when someone changed it since it was read. */
  async change(id: string, body: z.infer<typeof changedReminderScenario>): Promise<void> {
    const { tx } = this.database;
    const found = await tx.reminderScenario.findUnique({ where: { id }, select: { code: true, name: true, audience: true } });
    if (!found) throw notFound();
    await this.allowed(tx);
    // The two of the catalogue: their name and clientele are those of every mandate and case that names them by code.
    if (found.code && (body.name !== found.name || body.audience !== found.audience)) throw new ApiError(422, 'SCENARIO_FIXED');
    const by = await this.author(tx);
    const { count } = await named(() =>
      tx.reminderScenario.updateMany({
        where: { id, version: body.version },
        data: {
          name: body.name,
          audience: body.audience,
          steps: sortedSteps(body.steps),
          version: { increment: 1 },
          updatedBy: by.userId,
          onBehalfOfId: by.behalf,
          updatedAt: new Date(),
        },
      }),
    );
    if (count === 0) throw conflict('CHANGED');
    await this.audit.log({ action: 'REMINDER_SCENARIO_CHANGED', entity: { type: 'reminder_scenario', id } });
  }

  /** Hidden: offered for no new mandate or case; those that follow it keep it. The two of the catalogue stay. */
  async show(id: string, { version, hidden }: z.infer<typeof reminderScenarioVisibility>): Promise<void> {
    const { tx } = this.database;
    const found = await tx.reminderScenario.findUnique({ where: { id }, select: { code: true, hidden: true } });
    if (!found) throw notFound();
    await this.allowed(tx);
    if (found.code) throw new ApiError(422, 'SCENARIO_FIXED');
    const by = await this.author(tx);
    const { count } = await tx.reminderScenario.updateMany({
      where: { id, version },
      data: { hidden, version: { increment: 1 }, updatedBy: by.userId, onBehalfOfId: by.behalf, updatedAt: new Date() },
    });
    if (count === 0) throw conflict('CHANGED');
    if (found.hidden !== hidden)
      await this.audit.log({ action: hidden ? 'REMINDER_SCENARIO_HIDDEN' : 'REMINDER_SCENARIO_SHOWN', entity: { type: 'reminder_scenario', id } });
  }

  /**
   * What a new mandate or case keeps: a scenario of the firm that is not hidden, unless it is the one it already follows,
   * and the code of its clientele. Without a scenario of the firm, the code alone names one of the catalogue.
   */
  async choice(wanted: WantedScenario, kept: string | null = null): Promise<ScenarioChoice> {
    if (!wanted.scenarioId) return { scenario: wanted.scenario, scenarioId: null };
    const found = await this.database.tx.reminderScenario.findUnique({
      where: { id: wanted.scenarioId },
      select: { id: true, code: true, audience: true, hidden: true },
    });
    if (!found || (found.hidden && found.id !== kept)) throw new ApiError(422, 'SCENARIO_UNKNOWN');
    // One of the catalogue is named by its code, as before.
    return found.code ? { scenario: found.code, scenarioId: null } : { scenario: found.audience, scenarioId: found.id };
  }

  /** The scenario a case follows: its own, else its mandate's, else the one of the catalogue of its code (B2B by default). */
  async followed(choices: readonly (ScenarioChoice | { scenario: Code | null; scenarioId: string | null } | null)[]): Promise<FollowedScenario> {
    const { tx } = this.database;
    const chosen = choices.find((item) => item && (item.scenarioId || item.scenario));
    const found = chosen?.scenarioId ? await tx.reminderScenario.findUnique({ where: { id: chosen.scenarioId }, select: { name: true, steps: true } }) : null;
    if (found) return { name: found.name, steps: stepsOf(found.steps) };
    const code: Code = chosen?.scenario ?? 'BUSINESS';
    const builtIn = await tx.reminderScenario.findUnique({ where: { code }, select: { name: true, steps: true } });
    return builtIn ? { name: builtIn.name, steps: stepsOf(builtIn.steps) } : { name: SCENARIO_LABELS[code], steps: [] };
  }

  /** Asked to PostgreSQL, never to the header of the request: who acts as the Director for the settings of the firm. */
  private async allowed(tx: Transaction): Promise<void> {
    const [row] = await tx.$queryRaw<{ allowed: boolean | null }[]>`SELECT app.acts_as_director('ADMINISTRATIVE') AS allowed`;
    if (!row?.allowed) throw new ApiError(403, 'FORBIDDEN');
  }

  private async author(tx: Transaction): Promise<{ userId: string; behalf: string | null }> {
    const [row] = await tx.$queryRaw<{ user_id: string; behalf: string | null }[]>`SELECT app.user_id() AS user_id, app.on_behalf_of() AS behalf`;
    if (!row) throw new ApiError(403, 'FORBIDDEN');
    return { userId: row.user_id, behalf: row.behalf };
  }
}

/** Two scenarios never share a name, whatever its case. */
async function named<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (takenIndex(error) === 'reminder_scenarios_name') throw conflict('SCENARIO_NAME_TAKEN');
    throw error;
  }
}
