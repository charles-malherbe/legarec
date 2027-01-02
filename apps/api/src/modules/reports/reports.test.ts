import { formatCents, reportsData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let creditor: string;
let other: string;
let reference = 81_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const read = async (as: string, of = creditor) => {
  const answer = await test.call('GET', `/staff/reports?creditor=${of}`, { as });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return reportsData.parse(answer.body);
};
const kpi = (data: Awaited<ReturnType<typeof read>>, period: 'month' | 'quarter' | 'year', label: string) =>
  data.periods[period].kpis.find((item) => item.label === label);
/** A case of one invoice, entrusted today. */
const makeCase = async (officer: string | null, cents: number, of = creditor) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Débiteur ${(reference += 1)}`]);
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [`LGR-2026-${reference}`, of, debtor!.id, officer, 'OVERDUE'],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', current_date - 75, current_date - 45, $3, $3)",
    [made!.id, of, cents],
  );
  return made!.id;
};
let cheque = 7_000_000;
/** A cheque received today; the test reads sums, not what each cent was allocated to. */
const pay = (id: string, cents: number, status = 'CASHED', of = creditor, monthsAgo = 0) =>
  rows(
    `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, settled_at, bounced_at, cheque_number, bank, recorded_by)
       VALUES ($1, $2, 'CHEQUE', $3, $4::payment_status, ((now() AT TIME ZONE 'Europe/Paris')::date - make_interval(months => $7::int))::date, CASE WHEN $4 = 'CASHED' THEN now() END,
         CASE WHEN $4 = 'BOUNCED' THEN now() END, $5, 'BNP', $6) RETURNING id)
     , a AS (INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', $3 FROM p
       RETURNING id, payment_id)
     INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents, reverses_id)
     SELECT $1, $2, a.payment_id, 'OVERPAYMENT', -$3, a.id FROM a WHERE $4 = 'BOUNCED'`,
    [id, of, cents, status, String((cheque += 1)), test.s.manager, monthsAgo],
  );
const close = (id: string, status: 'SETTLED' | 'LOST', days: number) =>
  rows(
    "UPDATE cases SET status = $2::case_status, closed_on = (now() AT TIME ZONE 'Europe/Paris')::date, opened_on = (now() AT TIME ZONE 'Europe/Paris')::date - $3::int WHERE id = $1",
    [id, status, days],
  );

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Rapports Delta') RETURNING id"))[0]!.id;
  other = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Rapports Rhône') RETURNING id"))[0]!.id;
  const mine = await makeCase(test.s.officerA, 100_000);
  await pay(mine, 40_000);
  // A cheque that bounced recovered nothing.
  await pay(mine, 7_000, 'BOUNCED');
  const theirs = await makeCase(test.s.officerB, 50_000);
  await pay(theirs, 10_000);
  await makeCase(null, 25_000);
  // Closed: one settled in 10 days by A, one lost without a cent by B, one lost after a payment by B.
  const settled = await makeCase(test.s.officerA, 20_000);
  await pay(settled, 20_000);
  await rows('UPDATE case_invoices SET principal_paid_cents = principal_cents WHERE case_id = $1', [settled]);
  await close(settled, 'SETTLED', 10);
  await close(await makeCase(test.s.officerB, 30_000), 'LOST', 40);
  const partial = await makeCase(test.s.officerB, 60_000);
  await pay(partial, 5_000);
  await close(partial, 'LOST', 40);
  // A case of the Director, paid: the manager reads nothing of it.
  await pay(await makeCase(test.s.director, 200_000), 50_000);
  // Another creditor, held by B alone.
  await pay(await makeCase(test.s.officerB, 900_000, other), 300_000, 'CASHED', other);
});
afterAll(() => test.stop());

describe('the reports', () => {
  it('sets each period against the previous one stopped at the same day, and shows no week or month to come (22/12/2026)', async () => {
    const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Rapports Évolution') RETURNING id");
    const own = made!.id;
    const id = await makeCase(test.s.officerA, 100_000, own);
    await pay(id, 30_000, 'CASHED', own);
    await pay(id, 20_000, 'CASHED', own, 1);
    await pay(id, 60_000, 'CASHED', own, 12);
    const data = await read('manager', own);
    expect(kpi(data, 'month', 'Recouvré')?.change).toMatchObject({ percent: 50 });
    const year = kpi(data, 'year', 'Recouvré');
    expect(year?.change?.versus).toMatch(/^\d{4}$/u);
    // Last month is of this year, but in January: then it is of the year before, later than the day that one is stopped at.
    const [{ month }] = (await rows<{ month: number }>("SELECT extract(month FROM now() AT TIME ZONE 'Europe/Paris')::int AS month")) as [{ month: number }];
    expect(year?.change?.percent).toBe(month === 1 ? -50 : -16.7);
    // Entrusted today alone: nothing before, so no change is given.
    expect(kpi(data, 'month', 'Nouvelles créances confiées')?.change).toBeUndefined();
    expect(kpi(data, 'month', 'Taux de recouvrement')?.percent).toBe(110);
    expect(data.periods.year.bars).toHaveLength(month);
  });
  it('counts for each one the cases PostgreSQL lets them read', async () => {
    const officer = await read('officerA');
    expect(officer.scope).toBe('PERSONAL');
    for (const period of ['month', 'quarter', 'year'] as const) {
      expect(kpi(officer, period, 'Recouvré')).toMatchObject({ value: formatCents(60_000), delta: '2 paiements' });
      expect(kpi(officer, period, 'Nouvelles créances confiées')).toMatchObject({ value: formatCents(120_000), delta: '2 factures' });
      expect(kpi(officer, period, 'Taux de recouvrement')).toMatchObject({ value: '50 %', delta: '1 facture soldée sur 2' });
      // Taken out of the statistics (05/12/2026).
      expect(kpi(officer, period, 'Délai moyen de recouvrement')).toBeUndefined();
      // Every bar of a period adds up to its figures.
      expect(officer.periods[period].bars.reduce((sum, bar) => sum + bar.recovered, 0)).toBe(60_000);
      expect(officer.periods[period].bars.reduce((sum, bar) => sum + bar.entrusted, 0)).toBe(120_000);
    }
    expect(kpi(officer, 'year', 'Irrécouvrable')).toMatchObject({ value: formatCents(0), delta: '0 dossier', tone: 'neutral' });
    expect(kpi(officer, 'month', 'Irrécouvrable')).toBeUndefined();
    expect(officer.outcomes.map((item) => item.percent)).toEqual([100, 0, 0]);
    // Their own line, and nobody else's.
    const figures = { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 60_000 };
    expect(officer.team).toEqual([
      {
        id: test.s.officerA,
        name: expect.any(String),
        cases: 1,
        overdueReminders: 0,
        kept: null,
        rate: 50,
        periods: { month: figures, quarter: figures, year: figures },
      },
    ]);

    const manager = await read('manager');
    expect(manager.scope).toBe('TEAM');
    expect(kpi(manager, 'year', 'Recouvré')).toMatchObject({ value: formatCents(75_000), delta: '4 paiements' });
    expect(kpi(manager, 'year', 'Irrécouvrable')).toMatchObject({ value: formatCents(90_000), delta: '2 dossiers', tone: 'bad' });
    expect(manager.outcomes).toEqual([
      { label: 'Recouvré intégralement', percent: 33, tone: 'success' },
      { label: 'Recouvré partiellement', percent: 33, tone: 'teal' },
      { label: 'Irrécouvrable', percent: 33, tone: 'danger' },
    ]);
    expect(manager.team.find((item) => item.id === test.s.officerB)).toMatchObject({ cases: 1, rate: 11, periods: { year: { recovered: 15_000 } } });
    expect(manager.team.find((item) => item.id === test.s.manager)).toMatchObject({ cases: 0, rate: 0, periods: { year: { recovered: 0 } } });
    // The portfolio of the Director is theirs: not in the figures of the manager, nor a line of their team.
    expect(manager.team.map((item) => item.id)).not.toContain(test.s.director);
    expect(kpi(manager, 'year', 'Nouvelles créances confiées')?.value).toBe(formatCents(285_000));
    const director = await read('director');
    expect(director.scope).toBe('GLOBAL');
    expect(kpi(director, 'year', 'Recouvré')).toMatchObject({ value: formatCents(125_000), delta: '5 paiements' });
    expect(kpi(director, 'year', 'Nouvelles créances confiées')?.value).toBe(formatCents(485_000));
    expect(director.team.find((item) => item.id === test.s.director)).toMatchObject({ cases: 1, rate: 25, periods: { year: { recovered: 50_000 } } });
    // The same without naming the creditor: the manager still counts nothing of the Director.
    const [all, whole] = [await read('manager', 'all'), await read('director', 'all')];
    expect(all.team.map((item) => item.id)).not.toContain(test.s.director);
    const amount = (data: typeof all) => data.periods.year.bars.reduce((sum, bar) => sum + bar.recovered, 0);
    expect(amount(whole) - amount(all)).toBeGreaterThanOrEqual(50_000);
    // The Developer reads the reports as the Director (19/12/2026).
    const developer = await read('developerAlone');
    expect(developer.scope).toBe('GLOBAL');
    expect(developer.periods).toEqual(director.periods);
    // Every colleague but the Developers (02/01/2027).
    expect(whole.team.map((item) => item.id)).toContain(test.s.director);
    for (const data of [all, whole, developer]) expect(data.team.map((item) => item.id)).not.toContain(test.s.developer);
  });

  it('shows nothing of a creditor whose cases one does not read, as of a creditor that has none', async () => {
    const hidden = await read('officerA', other);
    const unknown = await read('officerA', randomUUID());
    expect(hidden).toEqual(unknown);
    expect(kpi(hidden, 'year', 'Recouvré')).toMatchObject({ value: formatCents(0), delta: '0 paiement' });
    expect(kpi(hidden, 'year', 'Taux de recouvrement')?.value).toBe('—');
    expect(hidden.team).toEqual([expect.objectContaining({ id: test.s.officerA, cases: 0, rate: 0 })]);
    expect(kpi(await read('officerB', other), 'year', 'Recouvré')?.value).toBe(formatCents(300_000));
    // Neither `all` nor an identifier: refused, never the figures of all under the name of one.
    for (const value of ['autre', 'ALL', `${creditor}x`, ''])
      expect((await test.call('GET', `/staff/reports?creditor=${value}`, { as: 'officerA' })).status, value).toBe(422);
    expect((await test.call('GET', '/staff/reports', { as: 'officerA' })).body).toEqual(JSON.parse(JSON.stringify(await read('officerA', 'all'))));
  });

  it('believes the role PostgreSQL knows, not the one that is announced', async () => {
    // The liar is the officer A, announced as the Director.
    const liar = await read('liar', 'all');
    expect(liar).toEqual(await read('officerA', 'all'));
    expect(liar.scope).toBe('PERSONAL');
  });

  it('invents neither a call, nor a promise, nor a report that would be sent', async () => {
    const data = await read('director');
    expect(data.promisesKept).toBeNull();
    expect(data.scheduled).toEqual([]);
    expect(data.team.every((item) => item.periods.year.calls === 0 && item.periods.year.promises === 0 && item.kept === null)).toBe(true);
  });

  it('counts over each period what each one did, as the team screen does, on the cases one reads only', async () => {
    const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Performance Delta') RETURNING id");
    const of = made!.id;
    const [a, mine, nobody] = [await makeCase(test.s.officerA, 90_000, of), await makeCase(test.s.director, 90_000, of), await makeCase(null, 90_000, of)];
    const sheet = (id: string, who: string, outcome: string, cents: number | null, ago = '0 days') =>
      rows(
        `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
         SELECT id, creditor_id, 'OUTBOUND', $2, now() - $5::interval, now() - $5::interval, $3::call_outcome, CASE $3 WHEN 'NO_ANSWER' THEN 'NON_REPONSE' ELSE 'PROMESSE' END, $4::bigint,
           CASE WHEN $4::bigint IS NOT NULL THEN (now() AT TIME ZONE 'Europe/Paris')::date - 1 END, CASE WHEN $4::bigint IS NOT NULL THEN 'TRANSFER' END,
           now() - $5::interval FROM cases WHERE id = $1`,
        [id, who, outcome, cents, ago],
      );
    // Today: an answer and a call without one. Last year: in no period of this one.
    await sheet(a, test.s.officerA, 'PROMISE_TO_PAY', 30_000);
    await sheet(a, test.s.officerA, 'NO_ANSWER', null);
    await sheet(a, test.s.officerA, 'NO_ANSWER', null, '400 days');
    await sheet(mine, test.s.officerA, 'NO_ANSWER', null);
    await pay(a, 12_000, 'CASHED', of);
    await pay(nobody, 5_000, 'CASHED', of);
    const event = (id: string, title: string, at = 'now()') =>
      rows(
        `INSERT INTO case_events (case_id, creditor_id, kind, title, actor_kind, actor_label, occurred_at)
         SELECT id, creditor_id, 'REMINDER_SENT', $2, 'SYSTEM', 'Legarec', ${at} FROM cases WHERE id = $1`,
        [id, title],
      );
    await event(a, 'Relance envoyée');
    await event(a, 'Relance notée partie');
    // No reminder: a document, and a reminder of last year.
    await event(a, 'Document envoyé');
    await event(a, 'Relance envoyée', "now() - interval '400 days'");
    // Late in the agenda; done, to come and older than the month it shows: not late.
    const plan = (days: number, done = false) =>
      rows(
        `INSERT INTO planned_reminders (case_id, creditor_id, kind, due_on, title, created_by, done_at)
         SELECT id, creditor_id, 'CALL', (now() AT TIME ZONE 'Europe/Paris')::date + $2::int, 'Rappel', $3, CASE WHEN $4 THEN now() END FROM cases WHERE id = $1`,
        [a, days, test.s.officerA, done],
      );
    await plan(-2);
    await plan(-3, true);
    await plan(4);
    await plan(-31);

    const line = (data: Awaited<ReturnType<typeof read>>) => data.team.find((item) => item.id === test.s.officerA)!;
    const expected = { calls: 2, promises: 1, promisedAmount: 30_000, reminders: 2, recovered: 12_000 };
    const manager = await read('manager', of);
    // The promise fell due yesterday, before anything came.
    expect(line(manager)).toMatchObject({ cases: 1, overdueReminders: 1, rate: 13, periods: { month: expected, quarter: expected, year: expected } });
    expect(manager.unassigned).toEqual({ month: 5_000, quarter: 5_000, year: 5_000 });
    expect(line(await read('officerA', of))).toMatchObject({ periods: { month: expected } });
    expect((await read('officerA', of)).unassigned).toEqual({ month: 0, quarter: 0, year: 0 });
    // The call on the case of the Director: counted for the Director alone.
    expect(line(await read('director', of)).periods.month.calls).toBe(3);
    // The lines and what nobody holds add up to the « Recouvré » of the period.
    const sum = manager.team.reduce((total, item) => total + item.periods.year.recovered, manager.unassigned.year);
    expect(sum).toBe(manager.periods.year.bars.reduce((total, bar) => total + bar.recovered, 0));
    const file = await test.call('GET', `/staff/reports/export?creditor=${of}&period=month&format=csv`, { as: 'manager' });
    expect(new TextDecoder().decode(file.body as Uint8Array)).toContain('Relances;Relances en retard;Recouvré (€);Taux (%)');
  });

  it('says the monthly goal to those who steer, all creditors together only', async () => {
    const key = 'firm.regles.monthly-goal';
    expect(await read('director', 'all')).not.toHaveProperty('monthlyGoal');
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [key, '40 000', test.s.director]);
    try {
      for (const as of ['director', 'manager']) expect((await read(as, 'all')).monthlyGoal, as).toBe(4_000_000);
      expect(await read('director')).not.toHaveProperty('monthlyGoal');
      for (const as of ['officerA', 'liar']) expect(await read(as, 'all'), as).not.toHaveProperty('monthlyGoal');
    } finally {
      await rows('DELETE FROM settings WHERE key = $1', [key]);
    }
  });

  it('shows the fees invoiced, credit notes taken off, to the Director and the holder of the administrative delegation only', async () => {
    let number = 87_000;
    const issue = async (kind: 'INVOICE' | 'CREDIT_NOTE', net: number, of = creditor, corrected: string | null = null, daysAgo = 0) => {
      const [made] = await rows<{ id: string }>(
        `INSERT INTO billing_documents (kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, corrected_id, reason, scope, follow_up, created_by)
         VALUES ($1::billing_kind, $2, $3, (now() AT TIME ZONE 'Europe/Paris')::date - $12::int, $4, $5, $6, $7, $8, $9::credit_note_scope, $10::credit_note_follow_up, $11)
         RETURNING id`,
        [
          kind,
          `${kind === 'INVOICE' ? 'FA' : 'AV'}-2026-${(number += 1)}`,
          of,
          net,
          Math.round(net * 0.2),
          net + Math.round(net * 0.2),
          corrected,
          corrected && 'Erreur de taux',
          corrected && 'PARTIAL',
          corrected && 'DEDUCTED',
          test.s.director,
          daysAgo,
        ],
      );
      return made!.id;
    };
    const first = await issue('INVOICE', 120_000);
    await issue('INVOICE', 30_000);
    await issue('CREDIT_NOTE', 10_000, creditor, first);
    await issue('INVOICE', 500_000, other);
    // Last year: in no period of this one.
    await issue('INVOICE', 70_000, creditor, null, 400);

    for (const as of ['director', 'manager'] as const) {
      const data = await read(as);
      for (const period of ['month', 'quarter'] as const)
        expect(kpi(data, period, 'Honoraires'), as).toEqual({
          label: 'Honoraires',
          value: formatCents(140_000, { decimals: 'never' }),
          delta: '2 factures, 1 avoir',
          tone: 'neutral',
          // The exact amount, for the PDF.
          cents: 140_000,
        });
      // As the mock-up: the year shows « Irrécouvrable » in its place.
      expect(kpi(data, 'year', 'Honoraires')).toBeUndefined();
      // Of all the creditors: the invoice of the other one counts too.
      expect(kpi(await read(as, 'all'), 'month', 'Honoraires')?.value).toBe(formatCents(640_000, { decimals: 'never' }));
    }
    // The export says what the screen says.
    const file = await test.call('GET', `/staff/reports/export?creditor=${creditor}&period=month&format=csv`, { as: 'director' });
    expect(file.status).toBe(200);
    expect(new TextDecoder().decode(file.body as Uint8Array)).toContain(`Honoraires;${formatCents(140_000, { decimals: 'never' })};2 factures, 1 avoir`);

    // Neither an officer, nor the Developer, nor the liar; nor the manager once the delegation is withdrawn.
    for (const as of ['officerA', 'officerB', 'liar']) {
      const data = await read(as, 'all');
      for (const period of ['month', 'quarter', 'year'] as const) expect(kpi(data, period, 'Honoraires'), as).toBeUndefined();
    }
    await rows("UPDATE delegations SET withdrawn_at = now(), withdrawn_by = $1 WHERE kind = 'ADMINISTRATIVE' AND withdrawn_at IS NULL", [test.s.director]);
    try {
      expect(kpi(await read('manager'), 'month', 'Honoraires')).toBeUndefined();
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'COLLECTION_MANAGER', $1)", [test.s.director]);
    }
  });

  it('finds no scheduled report to switch, and refuses whoever does not steer', async () => {
    const written = async () =>
      (await rows<{ audit: string; tasks: string }>('SELECT (SELECT count(*) FROM audit_log) AS audit, (SELECT count(*) FROM outbox) AS tasks'))[0];
    const before = await written();
    const toggle = (as: string) =>
      test.call('PUT', '/staff/reports/scheduled/r1', { as, body: { active: false }, headers: { 'idempotency-key': randomUUID() } });
    // The Developer steers as the Director (19/12/2026).
    for (const as of ['director', 'manager', 'developerAlone']) expect((await toggle(as)).status, as).toBe(404);
    for (const as of ['officerA', 'liar']) expect((await toggle(as)).status, as).toBe(403);
    expect((await test.call('PUT', '/staff/reports/scheduled/r1', { as: 'manager', body: {}, headers: { 'idempotency-key': randomUUID() } })).status).toBe(422);
    // Nothing was done: no line in the audit, no task to run.
    expect(await written()).toEqual(before);
  });
});
