import { formatCents, ROLE_LABELS, teamBlocks, teamData, teamExportQuery, teamQuery, directs } from '@legarec/contracts';
import { Controller, Get, Inject, Query } from '@nestjs/common';
import { ApiOkResponse, ApiTags } from '@nestjs/swagger';
import type { z } from 'zod';
import { Staff } from '../../platform/access/access';
import { Audit } from '../../platform/audit/audit';
import { Database } from '../../platform/database/database';
import { forbidden } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import { exportFile } from '../../platform/http/csv';
import { SettingValues } from '../settings/values';

type Data = z.infer<typeof teamData>;
interface Read {
  role: string | null;
  agents:
    | null
    | {
        id: string;
        name: string;
        role: 'CLAIMS_OFFICER' | 'COLLECTION_MANAGER';
        debtors: number;
        outstanding: number;
        cashed: number;
        creditors: string[];
        promises: number;
        promised: number;
        due: number;
        kept: number;
      }[];
}
/** Today, the last 7 days, the last 30 days: today included. */
const DAYS = { day: 0, week: 6, month: 29 } as const;
const share = (kept: number, due: number) => (due ? Math.round((kept / due) * 100) : null);
const plural = (count: number, word: string) => `${count.toLocaleString('fr-FR')} ${word}${count > 1 ? 's' : ''}`;

/**
 * The activity of the screen « Équipe »: the Director and the manager, on the cases PostgreSQL lets each read (the manager
 * and the officers hold none that either of them does not read). Known today: the portfolio each one follows and what was
 * cashed on it. Presence, calls, goals of calls, promises and durations come from the telephony (lot T): `telephony: false`
 * says their fields hold nothing, and no call is listed.
 */
@ApiTags('members')
@Controller('staff/team')
@Staff('DIRECTOR', 'COLLECTION_MANAGER')
export class TeamController {
  constructor(
    @Inject(Database) private readonly database: Database,
    @Inject(Audit) private readonly audit: Audit,
  ) {}

  @Get()
  @ApiOkResponse({ standardSchema: teamData })
  read(@Query({ schema: teamQuery }) { period }: z.infer<typeof teamQuery>): Promise<Data> {
    return this.activity(period);
  }

  /** The activity of the screen for the same period: a CSV, written in the audit log. */
  @Get('export')
  @ApiOkResponse({ description: 'Fichier Excel (ou CSV avec format=csv), sous un nom neutre.' })
  async export(@Query({ schema: teamExportQuery }) { period, format }: z.infer<typeof teamExportQuery>) {
    const data = await this.activity(period);
    await this.audit.log({ action: 'TEAM_EXPORTED', params: { count: data.agents.length } });
    return exportFile(teamBlocks(data), 'equipe', dayOf(new Date()), format);
  }

  private async activity(period: z.infer<typeof teamQuery>['period']): Promise<Data> {
    const today = dayOf(new Date());
    const since = new Date(Date.parse(`${today}T12:00:00Z`) - DAYS[period] * 86_400_000).toISOString().slice(0, 10);
    const kept = new Date(Date.parse(`${today}T12:00:00Z`) - 30 * 86_400_000).toISOString().slice(0, 10);
    const [{ data }] = (await this.database.tx.$queryRaw<{ data: Read }[]>`
      WITH promises AS (
        -- A promise of payment is kept when the case received, from the call to the promised day, at least what was promised.
        SELECT l.taken_by AS agent, (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AS made_on, l.promise_cents AS cents, l.promise_on AS due_on,
          (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p WHERE p.case_id = l.case_id AND p.status <> 'BOUNCED'
            AND p.received_on >= (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AND p.received_on <= l.promise_on) >= l.promise_cents AS kept
        FROM calls l WHERE l.outcome = 'PROMISE_TO_PAY' AND l.promise_cents IS NOT NULL AND l.promise_on IS NOT NULL
        UNION ALL
        -- A payment plan asked for, unless refused or cancelled; kept while it runs or once paid, not kept once in default,
        -- unknown while it waits for its agreements.
        SELECT pp.requested_by, (pp.created_at AT TIME ZONE 'Europe/Paris')::date, pp.total_cents, pp.first_due_on,
          CASE WHEN pp.status IN ('ACTIVE', 'DONE') THEN true WHEN pp.status = 'DEFAULT' THEN false END
        FROM payment_plans pp WHERE pp.status NOT IN ('REFUSED', 'CANCELLED', 'EXPIRED')
      )
      SELECT jsonb_build_object(
        'role', app.staff_role(),
        -- Nothing is computed for whoever will be refused.
        'agents', CASE WHEN app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.first_name || ' ' || u.last_name, 'role', u.role,
            'debtors', (SELECT count(DISTINCT c.debtor_id) FROM cases c WHERE c.officer_id = u.id AND c.closed_on IS NULL),
            'outstanding', (SELECT coalesce(sum(i.principal_cents - i.principal_paid_cents), 0) FROM case_invoices i JOIN cases c ON c.id = i.case_id
              WHERE c.officer_id = u.id AND c.closed_on IS NULL),
            'cashed', (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p JOIN cases c ON c.id = p.case_id
              WHERE c.officer_id = u.id AND p.status <> 'BOUNCED' AND p.received_on >= ${since}::date AND p.received_on <= ${today}::date),
            'creditors', (SELECT coalesce(jsonb_agg(k.name ORDER BY k.name), '[]') FROM creditors k
              WHERE k.id IN (SELECT c.creditor_id FROM cases c WHERE c.officer_id = u.id AND c.closed_on IS NULL)),
            -- Promises obtained over the period: a promise of payment on a call sheet, a payment plan asked for.
            'promises', (SELECT count(*) FROM promises o WHERE o.agent = u.id AND o.made_on >= ${since}::date AND o.made_on <= ${today}::date),
            'promised', (SELECT coalesce(sum(o.cents), 0) FROM promises o WHERE o.agent = u.id AND o.made_on >= ${since}::date AND o.made_on <= ${today}::date),
            -- Kept: those due in the 30 days before today, whatever the period.
            'due', (SELECT count(*) FROM promises o WHERE o.agent = u.id AND o.kept IS NOT NULL AND o.due_on >= ${kept}::date AND o.due_on < ${today}::date),
            'kept', (SELECT count(*) FROM promises o WHERE o.agent = u.id AND o.kept AND o.due_on >= ${kept}::date AND o.due_on < ${today}::date)
          ) ORDER BY u.last_name, u.first_name, u.id), '[]')
          FROM users u WHERE u.status = 'ACTIVE' AND (u.role IN ('CLAIMS_OFFICER', 'COLLECTION_MANAGER')
            -- Every colleague but the Developers (02/01/2027); the manager reads nothing of a Director's cases, so not their line either.
            OR (u.role = 'DIRECTOR' AND app.staff_role() = 'DIRECTOR'))) END
      ) AS data`) as [{ data: Read }];
    // The role as PostgreSQL knows it: individual figures are for the Director and the manager alone.
    if ((!directs(data.role) && data.role !== 'COLLECTION_MANAGER') || !data.agents) throw forbidden();
    // Optional: empty, no goal is shown (as on the dashboard).
    const typed = (await SettingValues.read(this.database.tx)).text('firm', 'regles', 'monthly-goal').replace(/\s/gu, '').replace(',', '.');
    const goal = typed ? Math.round(Number(typed) * 100) || null : null;
    const due = data.agents.reduce((sum, agent) => sum + agent.due, 0);
    return {
      agents: data.agents.map((agent) => ({
        id: agent.id,
        name: agent.name,
        roleLabel: ROLE_LABELS[agent.role],
        scope:
          agent.creditors.length === 0
            ? 'Aucun dossier en cours'
            : agent.creditors.length > 3
              ? plural(agent.creditors.length, 'créancier')
              : agent.creditors.join(', '),
        book: `${plural(agent.debtors, 'débiteur')} · ${formatCents(agent.outstanding)}`,
        cashed: agent.cashed,
        // Unknown without the telephony: none of these is a figure, and the screen shows none. Promises are read above.
        presence: 'AWAY',
        status: '—',
        calls: 0,
        goal: 0,
        reached: 0,
        promises: agent.promises,
        promisedAmount: agent.promised,
        average: '—',
        kept: share(agent.kept, agent.due),
        login: '—',
        pause: '—',
        live: null,
        hours: [],
      })),
      calls: [],
      callsTotal: 0,
      alerts: [],
      telephony: false,
      promises: true,
      promisesKept: share(
        data.agents.reduce((sum, agent) => sum + agent.kept, 0),
        due,
      ),
      cashGoal: goal,
    };
  }
}
