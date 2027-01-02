import { changeOf, formatCents, ROLE_LABELS, scheduledReportMeta, type reportsData, type TeamFigures } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database, type Transaction } from '../../platform/database/database';
import { forbidden } from '../../platform/errors/api-error';
import { capitalized, dayOf } from '../../platform/format';
import { SettingValues } from '../settings/values';

type Data = z.infer<typeof reportsData>;
type Report = Data['periods']['month'];
type Kpi = Report['kpis'][number];
interface Daily {
  day: string;
  amount: number;
  count: number;
}
interface Read {
  role: 'DIRECTOR' | 'COLLECTION_MANAGER' | 'CLAIMS_OFFICER' | 'DEVELOPER' | null;
  payments: Daily[];
  entrusted: Daily[];
  /** Settled cases by the day they closed: `amount` is the sum of the days they stayed open. */
  settled: Daily[];
  lost: { count: number; left: number };
  totals: { entrusted: number; recovered: number; invoices: number; invoicesSettled: number };
  outcomes: { settled: number; partial: number; lost: number };
  team: {
    id: string;
    name: string;
    cases: number;
    entrusted: number;
    recovered: number;
    overdue: number;
    due: number;
    kept: number;
    periods: Record<'month' | 'quarter' | 'year', TeamFigures>;
  }[];
  unassigned: Data['unassigned'];
}
/** Invoiced before VAT, credit notes taken off: null for whoever does not read the billing (question 201). */
type Fees = { net: number; invoices: number; creditNotes: number } | null;
type PeriodFees = Record<'month' | 'quarter' | 'monthBefore' | 'quarterBefore', Fees>;

const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const SCOPES = { DIRECTOR: 'GLOBAL', COLLECTION_MANAGER: 'TEAM', CLAIMS_OFFICER: 'PERSONAL' } as const;
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
const plural = (count: number, one: string, many: string) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;
const two = (value: number) => String(value).padStart(2, '0');
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
/** Unknown, rather than zero, of nothing. */
const share = (part: number, whole: number) => (whole ? percent(part, whole) : null);
/** Last day of a month, 1 to 12. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const kpi = (label: string, value: string, delta: string, tone: Kpi['tone'] = 'neutral'): Kpi => ({ label, value, delta, tone });
/** An amount: whole euros on the screen, the cents kept for the PDF. */
const money = (label: string, cents: number, delta: string, tone: Kpi['tone'] = 'neutral'): Kpi => ({
  ...kpi(label, formatCents(cents, { decimals: 'never' }), delta, tone),
  cents,
});

/** The same day `months` earlier, the last day of a shorter month when it has none (31/03 → 28/02). */
export function monthsBefore(today: string, months: number): string {
  const [year, month, day] = today.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  return `${target.toISOString().slice(0, 7)}-${two(Math.min(day, last))}`;
}
/** The figure against the same one of the previous period; nothing from nothing. */
const against = (label: string, current: number, previous: number, versus: string): Pick<Kpi, 'change'> => {
  const { change } = changeOf({ label, kind: 'money', current, previous });
  return change === null ? {} : { change: { percent: change, versus } };
};

/**
 * The screen « Rapports ». PostgreSQL decides which cases each one reads (policies of `cases`, `case_invoices` and
 * `payments`): every figure is an aggregate of those rows, nothing here filters by role, and a creditor the person reads no
 * case of answers as one that has none. « Honoraires » (month and quarter, as the
 * mock-up) come from the invoices of the firm, for the Director and the holder of the administrative delegation only
 * (`app.report_fees`). The calls of the team are the call sheets saved, its promises those of « Équipe »
 * (question 254). `today` is the last day counted: today for the screen, the day before for a scheduled report.
 */
export async function readReports(tx: Transaction, creditor: string, today: string): Promise<Data> {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const only = creditor === 'all' ? null : creditor;
  const from = `${year}-01-01`;
  // The payments and the debts entrusted are read from the previous year on: each period is set against the one before.
  const before = `${year - 1}-01-01`;
  const monthStart = `${today.slice(0, 7)}-01`;
  const quarterStart = `${year}-${two(Math.floor((month - 1) / 3) * 3 + 1)}-01`;
  const [{ data }] = (await tx.$queryRaw<{ data: Read }[]>`
    WITH seen AS (
      SELECT c.id, c.officer_id, c.status, c.opened_on, c.closed_on FROM cases c WHERE ${only}::uuid IS NULL OR c.creditor_id = ${only}::uuid
    ), inv AS (
      SELECT i.case_id, sum(i.principal_cents + CASE WHEN i.state = 'WRITTEN_OFF' THEN i.waived_cents ELSE 0 END) AS entrusted, sum(i.principal_cents - i.principal_paid_cents) AS left_cents, count(*) AS invoices,
        count(*) FILTER (WHERE i.principal_paid_cents >= i.principal_cents AND i.state NOT IN ('CREDITED', 'WRITTEN_OFF')) AS settled
      FROM case_invoices i WHERE i.case_id IN (SELECT s.id FROM seen s) GROUP BY i.case_id
    ), pay AS (
      SELECT p.case_id, sum(p.amount_cents) AS recovered FROM payments p
      WHERE p.status <> 'BOUNCED' AND p.case_id IN (SELECT s.id FROM seen s) GROUP BY p.case_id
    ), promises AS (
      -- As « Équipe » (question 254). A promise of payment is kept when the case received, from the call to the promised
      -- day, at least what was promised.
      SELECT l.taken_by AS agent, (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AS made_on, l.promise_cents AS cents, l.promise_on AS due_on,
        (SELECT coalesce(sum(p.amount_cents), 0) FROM payments p WHERE p.case_id = l.case_id AND p.status <> 'BOUNCED'
          AND p.received_on >= (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AND p.received_on <= l.promise_on) >= l.promise_cents AS kept
      FROM calls l WHERE l.outcome = 'PROMISE_TO_PAY' AND l.promise_cents IS NOT NULL AND l.promise_on IS NOT NULL AND l.case_id IN (SELECT s.id FROM seen s)
      UNION ALL
      -- A payment plan asked for, unless refused or cancelled; unknown while it waits for its agreements.
      SELECT pp.requested_by, (pp.created_at AT TIME ZONE 'Europe/Paris')::date, pp.total_cents, pp.first_due_on,
        CASE WHEN pp.status IN ('ACTIVE', 'DONE') THEN true WHEN pp.status = 'DEFAULT' THEN false END
      FROM payment_plans pp WHERE pp.status NOT IN ('REFUSED', 'CANCELLED', 'EXPIRED') AND pp.case_id IN (SELECT s.id FROM seen s)
    ), facts AS (
      -- What each one did, a line each: calls and promises to whoever obtained them, reminders and payments to whoever
      -- holds the case today (as « Équipe »).
      SELECT l.taken_by AS agent, (l.qualified_at AT TIME ZONE 'Europe/Paris')::date AS day, 'CALL' AS kind, 0::bigint AS cents
      FROM calls l WHERE l.qualified_at IS NOT NULL AND l.case_id IN (SELECT s.id FROM seen s)
      UNION ALL
      SELECT o.agent, o.made_on, 'PROMISE', o.cents FROM promises o
      UNION ALL
      -- The history names every sending, whatever its channel; a document or a notice that left is no reminder.
      SELECT s.officer_id, (e.occurred_at AT TIME ZONE 'Europe/Paris')::date, 'REMINDER', 0 FROM case_events e JOIN seen s ON s.id = e.case_id
      WHERE e.kind = 'REMINDER_SENT' AND e.title LIKE 'Relance %' AND e.occurred_at >= ${from}::date::timestamp AT TIME ZONE 'Europe/Paris'
      UNION ALL
      SELECT s.officer_id, p.received_on, 'PAYMENT', p.amount_cents FROM payments p JOIN seen s ON s.id = p.case_id WHERE p.status <> 'BOUNCED'
    ), spans(name, since) AS (
      VALUES ('month', ${monthStart}::date), ('quarter', ${quarterStart}::date), ('year', ${from}::date)
    ), did AS (
      SELECT f.agent, x.name, count(*) FILTER (WHERE f.kind = 'CALL') AS calls, count(*) FILTER (WHERE f.kind = 'PROMISE') AS promises,
        coalesce(sum(f.cents) FILTER (WHERE f.kind = 'PROMISE'), 0) AS promised, count(*) FILTER (WHERE f.kind = 'REMINDER') AS reminders,
        coalesce(sum(f.cents) FILTER (WHERE f.kind = 'PAYMENT'), 0) AS recovered
      FROM facts f JOIN spans x ON f.day >= x.since WHERE f.day <= ${today}::date GROUP BY f.agent, x.name
    )
    SELECT jsonb_build_object(
      'role', app.staff_role(),
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'amount', d.amount, 'count', d.count)), '[]') FROM (
        SELECT p.received_on AS day, sum(p.amount_cents) AS amount, count(*) AS count FROM payments p
        WHERE p.status <> 'BOUNCED' AND p.received_on >= ${before}::date AND p.received_on <= ${today}::date AND p.case_id IN (SELECT s.id FROM seen s)
        GROUP BY p.received_on) d),
      'entrusted', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'amount', d.amount, 'count', d.count)), '[]') FROM (
        SELECT (i.created_at AT TIME ZONE 'Europe/Paris')::date AS day, sum(i.principal_cents + CASE WHEN i.state = 'WRITTEN_OFF' THEN i.waived_cents ELSE 0 END) AS amount, count(*) AS count FROM case_invoices i
        WHERE (i.created_at AT TIME ZONE 'Europe/Paris')::date >= ${before}::date AND (i.created_at AT TIME ZONE 'Europe/Paris')::date <= ${today}::date
          AND i.case_id IN (SELECT s.id FROM seen s)
        GROUP BY 1) d),
      'settled', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'amount', d.amount, 'count', d.count)), '[]') FROM (
        SELECT s.closed_on AS day, sum(s.closed_on - s.opened_on) AS amount, count(*) AS count FROM seen s
        WHERE s.status = 'SETTLED' AND s.closed_on >= ${from}::date AND s.closed_on <= ${today}::date GROUP BY s.closed_on) d),
      'lost', (SELECT jsonb_build_object('count', count(*), 'left', coalesce(sum(inv.left_cents), 0)) FROM seen s LEFT JOIN inv ON inv.case_id = s.id
        WHERE s.status = 'LOST' AND s.closed_on >= ${from}::date AND s.closed_on <= ${today}::date),
      'totals', jsonb_build_object(
        'entrusted', (SELECT coalesce(sum(inv.entrusted), 0) FROM inv),
        'recovered', (SELECT coalesce(sum(pay.recovered), 0) FROM pay),
        'invoices', (SELECT coalesce(sum(inv.invoices), 0) FROM inv),
        'invoicesSettled', (SELECT coalesce(sum(inv.settled), 0) FROM inv)),
      'outcomes', (SELECT jsonb_build_object(
          'settled', count(*) FILTER (WHERE s.status = 'SETTLED'),
          'partial', count(*) FILTER (WHERE s.status = 'LOST' AND coalesce(pay.recovered, 0) > 0),
          'lost', count(*) FILTER (WHERE s.status = 'LOST' AND coalesce(pay.recovered, 0) = 0))
        FROM seen s LEFT JOIN pay ON pay.case_id = s.id WHERE s.closed_on IS NOT NULL),
      -- Whoever holds a case the person reads, and the active members who may hold some; an officer: themselves alone;
      -- anyone else (the Developer, refused below): nobody.
      'team', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'name', u.first_name || ' ' || u.last_name, 'cases', coalesce(t.open, 0),
          'entrusted', coalesce(t.entrusted, 0), 'recovered', coalesce(t.recovered, 0),
          -- Late in the agenda: the same month back as it shows.
          'overdue', (SELECT count(*) FROM planned_reminders r JOIN seen s ON s.id = r.case_id
            WHERE s.officer_id = u.id AND r.done_at IS NULL AND r.due_on < ${today}::date AND r.due_on >= ${today}::date - 30),
          'due', (SELECT count(*) FROM promises o WHERE o.agent = u.id AND o.kept IS NOT NULL AND o.due_on >= ${today}::date - 30 AND o.due_on < ${today}::date),
          'kept', (SELECT count(*) FROM promises o WHERE o.agent = u.id AND o.kept AND o.due_on >= ${today}::date - 30 AND o.due_on < ${today}::date),
          'periods', (SELECT jsonb_object_agg(x.name, jsonb_build_object('calls', coalesce(d.calls, 0), 'promises', coalesce(d.promises, 0),
            'promisedAmount', coalesce(d.promised, 0), 'reminders', coalesce(d.reminders, 0), 'recovered', coalesce(d.recovered, 0)))
            FROM spans x LEFT JOIN did d ON d.name = x.name AND d.agent = u.id)) ORDER BY u.last_name, u.first_name, u.id), '[]')
        FROM users u LEFT JOIN (
          SELECT s.officer_id, count(*) FILTER (WHERE s.closed_on IS NULL) AS open, coalesce(sum(inv.entrusted), 0) AS entrusted,
            coalesce(sum(pay.recovered), 0) AS recovered
          FROM seen s LEFT JOIN inv ON inv.case_id = s.id LEFT JOIN pay ON pay.case_id = s.id WHERE s.officer_id IS NOT NULL GROUP BY s.officer_id
        ) t ON t.officer_id = u.id
        WHERE CASE WHEN app.staff_role() = 'CLAIMS_OFFICER' THEN u.id = app.user_id()
          WHEN app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER')
            -- Never a Developer; a Director without a case too, for the Directors alone (02/01/2027).
            THEN u.role <> 'DEVELOPER' AND (t.officer_id IS NOT NULL OR (u.status = 'ACTIVE' AND (u.role IN ('CLAIMS_OFFICER', 'COLLECTION_MANAGER')
              OR (u.role = 'DIRECTOR' AND app.staff_role() = 'DIRECTOR'))))
          ELSE false END),
      'unassigned', (SELECT jsonb_object_agg(x.name, coalesce(d.recovered, 0)) FROM spans x LEFT JOIN did d ON d.name = x.name AND d.agent IS NULL)
    ) AS data`) as [{ data: Read }];
  // The role as PostgreSQL knows it: the one that decided what was read.
  const scope = data.role ? SCOPES[data.role === 'DEVELOPER' ? 'DIRECTOR' : data.role] : null;
  if (!scope) throw forbidden();
  const [fees] = (await tx.$queryRaw<PeriodFees[]>`
    SELECT app.report_fees(${only}::uuid, ${monthStart}::date, ${today}::date) AS month,
      app.report_fees(${only}::uuid, ${quarterStart}::date, ${today}::date) AS quarter,
      app.report_fees(${only}::uuid, ${monthsBefore(monthStart, 1)}::date, ${monthsBefore(today, 1)}::date) AS "monthBefore",
      app.report_fees(${only}::uuid, ${monthsBefore(quarterStart, 3)}::date, ${monthsBefore(today, 3)}::date) AS "quarterBefore"`) as [PeriodFees];
  // As « Facturation »: the issued invoices, and the credit notes that took part of them back.
  const feesKpi = (row: Fees, previous: Fees, versus: string): Kpi[] =>
    row
      ? [
          {
            ...money(
              'Honoraires',
              row.net,
              [plural(row.invoices, 'facture', 'factures'), ...(row.creditNotes ? [plural(row.creditNotes, 'avoir', 'avoirs')] : [])].join(', '),
            ),
            ...against('Honoraires', row.net, previous?.net ?? 0, versus),
          },
        ]
      : [];

  const between = (rows: Daily[], start: string, end: string) =>
    rows
      .filter((row) => row.day >= start && row.day <= end)
      .reduce((sum, row) => ({ amount: sum.amount + row.amount, count: sum.count + row.count }), { amount: 0, count: 0 });
  const upTo = `au ${today.slice(8, 10)}/${today.slice(5, 7)}`;
  const closed = data.outcomes.settled + data.outcomes.partial + data.outcomes.lost;
  const { totals } = data;
  const report = (
    text: string,
    start: string,
    months: number,
    versus: string,
    bars: [label: string, start: string, end: string][],
    more: Kpi[] = [],
  ): Report => {
    const recovered = between(data.payments, start, today);
    const entrusted = between(data.entrusted, start, today);
    // The previous period, stopped at the same day: a month under way is not set against a whole one.
    const [first, last] = [monthsBefore(start, months), monthsBefore(today, months)];
    return {
      text: `${text} (${upTo})`,
      kpis: [
        {
          ...money('Recouvré', recovered.amount, plural(recovered.count, 'paiement', 'paiements')),
          ...against('Recouvré', recovered.amount, between(data.payments, first, last).amount, versus),
        },
        {
          ...money('Nouvelles créances confiées', entrusted.amount, plural(entrusted.count, 'facture', 'factures')),
          ...against('Nouvelles créances confiées', entrusted.amount, between(data.entrusted, first, last).amount, versus),
        },
        // Of all that was entrusted, whatever the period: the rate of the dashboard.
        {
          ...kpi(
            'Taux de recouvrement',
            totals.entrusted ? `${percent(totals.recovered, totals.entrusted)} %` : '—',
            `${plural(totals.invoicesSettled, 'facture soldée', 'factures soldées')} sur ${totals.invoices.toLocaleString('fr-FR')}`,
          ),
          ...(totals.entrusted ? { percent: percent(totals.recovered, totals.entrusted) } : {}),
        },
        ...more,
      ],
      // A week or a month still to come has nothing to show (22/12/2026).
      bars: bars
        .filter(([, begins]) => begins <= today)
        .map(([label, begins, ends]) => ({
          label,
          entrusted: between(data.entrusted, begins, ends).amount,
          recovered: between(data.payments, begins, ends).amount,
        })),
    };
  };
  const monthBar = (index: number, label: string): [string, string, string] => [
    label,
    `${year}-${two(index)}-01`,
    `${year}-${two(index)}-${two(lastDay(year, index))}`,
  ];
  const prefix = `${year}-${two(month)}`;
  const quarter = Math.floor((month - 1) / 3);
  const quarterMonths = [1, 2, 3].map((offset) => quarter * 3 + offset);
  const lastMonth = monthName.format(new Date(Date.UTC(year, month - 2, 1)));
  const lastQuarter = quarter === 0 ? `T4 ${year - 1}` : `T${quarter}`;
  const long = (index: number) => capitalized(monthName.format(new Date(Date.UTC(year, index - 1, 1))));

  return {
    scope,
    periods: {
      month: report(
        `${long(month)} ${year}`,
        monthStart,
        1,
        lastMonth,
        [
          ['1–7', `${prefix}-01`, `${prefix}-07`],
          ['8–14', `${prefix}-08`, `${prefix}-14`],
          ['15–21', `${prefix}-15`, `${prefix}-21`],
          [`22–${lastDay(year, month)}`, `${prefix}-22`, `${prefix}-${two(lastDay(year, month))}`],
        ],
        feesKpi(fees.month, fees.monthBefore, lastMonth),
      ),
      quarter: report(
        `${quarter === 0 ? '1er' : `${quarter + 1}e`} trimestre ${year}`,
        quarterStart,
        3,
        lastQuarter,
        quarterMonths.map((index) => monthBar(index, long(index))),
        feesKpi(fees.quarter, fees.quarterBefore, lastQuarter),
      ),
      year: report(
        `Année ${year}`,
        from,
        12,
        String(year - 1),
        MONTHS.map((label, index) => monthBar(index + 1, label)),
        [money('Irrécouvrable', data.lost.left, plural(data.lost.count, 'dossier', 'dossiers'), data.lost.count ? 'bad' : 'neutral')],
      ),
    },
    // Of the closed cases the person reads. A case closes settled or lost: no other issue is recorded.
    outcomes: [
      { label: 'Recouvré intégralement', percent: percent(data.outcomes.settled, closed), tone: 'success' },
      { label: 'Recouvré partiellement', percent: percent(data.outcomes.partial, closed), tone: 'teal' },
      { label: 'Irrécouvrable', percent: percent(data.outcomes.lost, closed), tone: 'danger' },
    ],
    promisesKept: share(
      data.team.reduce((sum, row) => sum + row.kept, 0),
      data.team.reduce((sum, row) => sum + row.due, 0),
    ),
    team: data.team.map((row) => ({
      id: row.id,
      name: row.name,
      cases: row.cases,
      overdueReminders: row.overdue,
      kept: share(row.kept, row.due),
      rate: percent(row.recovered, row.entrusted),
      periods: row.periods,
    })),
    unassigned: data.unassigned,
    // Listed by the service, for whoever sets them.
    scheduled: [],
  };
}

const STEERING = ['DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER'];
/** Who may receive a scheduled report: whoever reads figures of the portfolio, the Developer too since 19/12/2026. */
export const REPORT_RECIPIENT_ROLES = ['DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] as const;

@Injectable()
export class ReportsService {
  constructor(@Inject(Database) private readonly database: Database) {}

  async read(creditor: string): Promise<Data> {
    const tx = this.database.tx;
    const data = await readReports(tx, creditor, dayOf(new Date()));
    if (!(await this.steers())) return data;
    const [reports, members] = await Promise.all([tx.scheduledReport.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }), this.recipients()]);
    // Optional, and of the whole firm: never against the figures of a single creditor.
    const typed = creditor === 'all' ? (await SettingValues.read(tx)).text('firm', 'regles', 'monthly-goal').replace(/\s/gu, '').replace(',', '.') : '';
    const goal = Math.round(Number(typed) * 100) || 0;
    const known = new Set(members.map((item) => item.id));
    return {
      ...data,
      ...(goal > 0 ? { monthlyGoal: goal } : {}),
      scheduled: reports.map((item) => {
        // A recipient who left the team receives nothing: neither counted nor kept on the screen.
        const recipients = item.recipients.filter((id) => known.has(id));
        return {
          id: item.id,
          title: item.title,
          meta: scheduledReportMeta(item.frequency, recipients.length),
          active: item.active,
          frequency: item.frequency,
          recipients,
          template: item.templateId,
        };
      }),
      scheduledRecipients: members.map((item) => ({ id: item.id, name: `${item.firstName} ${item.lastName}`, role: ROLE_LABELS[item.role] })),
    };
  }

  /** The Director and the manager, as PostgreSQL knows them. */
  async steers(): Promise<boolean> {
    const [{ role }] = (await this.database.tx.$queryRaw<{ role: string | null }[]>`SELECT app.staff_role()::text AS role`) as [{ role: string | null }];
    return STEERING.includes(role ?? '');
  }

  /** The active members of the team who read figures of the portfolio. */
  recipients() {
    return this.database.tx.user.findMany({
      where: { status: 'ACTIVE', role: { in: [...REPORT_RECIPIENT_ROLES] } },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
      select: { id: true, firstName: true, lastName: true, role: true },
    });
  }
}
