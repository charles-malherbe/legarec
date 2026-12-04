import { formatCents, REPORT_FREQUENCY_LABELS, ROLE_LABELS, type reportsData } from '@legarec/contracts';
import { Inject, Injectable } from '@nestjs/common';
import type { z } from 'zod';
import { Database, type Transaction } from '../../platform/database/database';
import { forbidden } from '../../platform/errors/api-error';
import { capitalized, dayOf } from '../../platform/format';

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
  team: { id: string; name: string; cases: number; entrusted: number; recovered: number }[];
}
/** Invoiced before VAT, credit notes taken off: null for whoever does not read the billing (question 201). */
type Fees = { net: number; invoices: number; creditNotes: number } | null;

const MONTHS = ['Janv.', 'Févr.', 'Mars', 'Avr.', 'Mai', 'Juin', 'Juil.', 'Août', 'Sept.', 'Oct.', 'Nov.', 'Déc.'];
const SCOPES = { DIRECTOR: 'GLOBAL', COLLECTION_MANAGER: 'TEAM', CLAIMS_OFFICER: 'PERSONAL' } as const;
const monthName = new Intl.DateTimeFormat('fr-FR', { month: 'long', timeZone: 'UTC' });
const plural = (count: number, one: string, many: string) => `${count.toLocaleString('fr-FR')} ${count > 1 ? many : one}`;
const two = (value: number) => String(value).padStart(2, '0');
const percent = (part: number, whole: number) => (whole ? Math.round((part / whole) * 100) : 0);
/** Last day of a month, 1 to 12. */
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();
const kpi = (label: string, value: string, delta: string, tone: Kpi['tone'] = 'neutral'): Kpi => ({ label, value, delta, tone });

/**
 * The screen « Rapports ». PostgreSQL decides which cases each one reads (policies of `cases`, `case_invoices` and
 * `payments`): every figure is an aggregate of those rows, nothing here filters by role, and a creditor the person reads no
 * case of answers as one that has none. « Honoraires » (month and quarter, as the
 * mock-up) come from the invoices of the firm, for the Director and the holder of the administrative delegation only
 * (`app.report_fees`). What the base does not hold is not shown: calls and promises come with the
 * telephony (lot T). `today` is the last day counted: today for the screen, the day before for a scheduled report.
 */
export async function readReports(tx: Transaction, creditor: string, today: string): Promise<Data> {
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const only = creditor === 'all' ? null : creditor;
  const from = `${year}-01-01`;
  const [{ data }] = (await tx.$queryRaw<{ data: Read }[]>`
    WITH seen AS (
      SELECT c.id, c.officer_id, c.status, c.opened_on, c.closed_on FROM cases c WHERE ${only}::uuid IS NULL OR c.creditor_id = ${only}::uuid
    ), inv AS (
      SELECT i.case_id, sum(i.principal_cents) AS entrusted, sum(i.principal_cents - i.principal_paid_cents) AS left_cents, count(*) AS invoices,
        count(*) FILTER (WHERE i.principal_paid_cents >= i.principal_cents) AS settled
      FROM case_invoices i WHERE i.case_id IN (SELECT s.id FROM seen s) GROUP BY i.case_id
    ), pay AS (
      SELECT p.case_id, sum(p.amount_cents) AS recovered FROM payments p
      WHERE p.status <> 'BOUNCED' AND p.case_id IN (SELECT s.id FROM seen s) GROUP BY p.case_id
    )
    SELECT jsonb_build_object(
      'role', app.staff_role(),
      'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'amount', d.amount, 'count', d.count)), '[]') FROM (
        SELECT p.received_on AS day, sum(p.amount_cents) AS amount, count(*) AS count FROM payments p
        WHERE p.status <> 'BOUNCED' AND p.received_on >= ${from}::date AND p.received_on <= ${today}::date AND p.case_id IN (SELECT s.id FROM seen s)
        GROUP BY p.received_on) d),
      'entrusted', (SELECT coalesce(jsonb_agg(jsonb_build_object('day', d.day, 'amount', d.amount, 'count', d.count)), '[]') FROM (
        SELECT (i.created_at AT TIME ZONE 'Europe/Paris')::date AS day, sum(i.principal_cents) AS amount, count(*) AS count FROM case_invoices i
        WHERE (i.created_at AT TIME ZONE 'Europe/Paris')::date >= ${from}::date AND (i.created_at AT TIME ZONE 'Europe/Paris')::date <= ${today}::date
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
          'entrusted', coalesce(t.entrusted, 0), 'recovered', coalesce(t.recovered, 0)) ORDER BY u.last_name, u.first_name, u.id), '[]')
        FROM users u LEFT JOIN (
          SELECT s.officer_id, count(*) FILTER (WHERE s.closed_on IS NULL) AS open, coalesce(sum(inv.entrusted), 0) AS entrusted,
            coalesce(sum(pay.recovered), 0) AS recovered
          FROM seen s LEFT JOIN inv ON inv.case_id = s.id LEFT JOIN pay ON pay.case_id = s.id WHERE s.officer_id IS NOT NULL GROUP BY s.officer_id
        ) t ON t.officer_id = u.id
        WHERE CASE WHEN app.staff_role() = 'CLAIMS_OFFICER' THEN u.id = app.user_id()
          WHEN app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER')
            THEN t.officer_id IS NOT NULL OR (u.status = 'ACTIVE' AND u.role IN ('CLAIMS_OFFICER', 'COLLECTION_MANAGER'))
          ELSE false END)
    ) AS data`) as [{ data: Read }];
  // The role as PostgreSQL knows it: the one that decided what was read.
  const scope = data.role && data.role !== 'DEVELOPER' ? SCOPES[data.role] : null;
  if (!scope) throw forbidden();
  const quarterStart = `${year}-${two(Math.floor((month - 1) / 3) * 3 + 1)}-01`;
  const [fees] = (await tx.$queryRaw<{ month: Fees; quarter: Fees }[]>`
    SELECT app.report_fees(${only}::uuid, ${`${today.slice(0, 7)}-01`}::date, ${today}::date) AS month,
      app.report_fees(${only}::uuid, ${quarterStart}::date, ${today}::date) AS quarter`) as [{ month: Fees; quarter: Fees }];
  // As « Facturation »: the issued invoices, and the credit notes that took part of them back.
  const feesKpi = (row: Fees): Kpi[] =>
    row
      ? [
          kpi(
            'Honoraires',
            formatCents(row.net, { decimals: 'never' }),
            [plural(row.invoices, 'facture', 'factures'), ...(row.creditNotes ? [plural(row.creditNotes, 'avoir', 'avoirs')] : [])].join(', '),
          ),
        ]
      : [];

  const between = (rows: Daily[], start: string, end: string) =>
    rows
      .filter((row) => row.day >= start && row.day <= end)
      .reduce((sum, row) => ({ amount: sum.amount + row.amount, count: sum.count + row.count }), { amount: 0, count: 0 });
  const upTo = `au ${today.slice(8, 10)}/${today.slice(5, 7)}`;
  const closed = data.outcomes.settled + data.outcomes.partial + data.outcomes.lost;
  const { totals } = data;
  const report = (text: string, start: string, bars: [label: string, start: string, end: string][], more: Kpi[] = []): Report => {
    const recovered = between(data.payments, start, today);
    const entrusted = between(data.entrusted, start, today);
    const settled = between(data.settled, start, today);
    return {
      text: `${text} (${upTo})`,
      kpis: [
        kpi('Recouvré', formatCents(recovered.amount, { decimals: 'never' }), plural(recovered.count, 'paiement', 'paiements')),
        kpi('Nouvelles créances confiées', formatCents(entrusted.amount, { decimals: 'never' }), plural(entrusted.count, 'facture', 'factures')),
        // Of all that was entrusted, whatever the period: the rate of the dashboard.
        kpi(
          'Taux de recouvrement',
          totals.entrusted ? `${percent(totals.recovered, totals.entrusted)} %` : '—',
          `${plural(totals.invoicesSettled, 'facture soldée', 'factures soldées')} sur ${totals.invoices.toLocaleString('fr-FR')}`,
        ),
        kpi(
          // From the opening of a case to its settlement.
          'Délai moyen de recouvrement',
          settled.count ? `${Math.round(settled.amount / settled.count)} j` : '—',
          settled.count ? `sur ${plural(settled.count, 'dossier réglé', 'dossiers réglés')}` : 'aucun dossier réglé',
        ),
        ...more,
      ],
      bars: bars.map(([label, first, last]) => ({
        label,
        entrusted: between(data.entrusted, first, last).amount,
        recovered: between(data.payments, first, last).amount,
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
  const long = (index: number) => capitalized(monthName.format(new Date(Date.UTC(year, index - 1, 1))));

  return {
    scope,
    periods: {
      month: report(`${long(month)} ${year}`, `${prefix}-01`, [
        ['1–7', `${prefix}-01`, `${prefix}-07`],
        ['8–14', `${prefix}-08`, `${prefix}-14`],
        ['15–21', `${prefix}-15`, `${prefix}-21`],
        [`22–${lastDay(year, month)}`, `${prefix}-22`, `${prefix}-${two(lastDay(year, month))}`],
      ], feesKpi(fees.month)),
      quarter: report(
        `${quarter === 0 ? '1er' : `${quarter + 1}e`} trimestre ${year}`,
        `${year}-${two(quarterMonths[0]!)}-01`,
        quarterMonths.map((index) => monthBar(index, long(index))),
        feesKpi(fees.quarter),
      ),
      year: report(
        `Année ${year}`,
        from,
        MONTHS.map((label, index) => monthBar(index + 1, label)),
        [kpi('Irrécouvrable', formatCents(data.lost.left, { decimals: 'never' }), plural(data.lost.count, 'dossier', 'dossiers'), data.lost.count ? 'bad' : 'neutral')],
      ),
    },
    // Of the closed cases the person reads. A case closes settled or lost: no other issue is recorded.
    outcomes: [
      { label: 'Recouvré intégralement', percent: percent(data.outcomes.settled, closed), tone: 'success' },
      { label: 'Recouvré partiellement', percent: percent(data.outcomes.partial, closed), tone: 'teal' },
      { label: 'Irrécouvrable', percent: percent(data.outcomes.lost, closed), tone: 'danger' },
    ],
    // Nothing records a promise nor what became of it: with the telephony (lot T).
    promisesKept: null,
    team: data.team.map((row) => ({
      id: row.id,
      name: row.name,
      cases: row.cases,
      calls: null,
      promises: null,
      recovered: row.recovered,
      rate: percent(row.recovered, row.entrusted),
    })),
    // Listed by the service, for whoever sets them.
    scheduled: [],
  };
}

const FREQUENCIES = REPORT_FREQUENCY_LABELS;
const STEERING = ['DIRECTOR', 'COLLECTION_MANAGER'];
/** Who may receive a scheduled report: whoever reads figures of the portfolio. The Developer reads no case. */
export const REPORT_RECIPIENT_ROLES = ['DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'] as const;

@Injectable()
export class ReportsService {
  constructor(@Inject(Database) private readonly database: Database) {}

  async read(creditor: string): Promise<Data> {
    const tx = this.database.tx;
    const data = await readReports(tx, creditor, dayOf(new Date()));
    if (!(await this.steers())) return data;
    const [reports, members] = await Promise.all([
      tx.scheduledReport.findMany({ orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      this.recipients(),
    ]);
    const known = new Set(members.map((item) => item.id));
    return {
      ...data,
      scheduled: reports.map((item) => {
        // A recipient who left the team receives nothing: neither counted nor kept on the screen.
        const recipients = item.recipients.filter((id) => known.has(id));
        return {
          id: item.id,
          title: item.title,
          meta: `${FREQUENCIES[item.frequency]} · ${recipients.length.toLocaleString('fr-FR')} destinataire${recipients.length > 1 ? 's' : ''} · CSV par e-mail`,
          active: item.active,
          frequency: item.frequency,
          recipients,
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
