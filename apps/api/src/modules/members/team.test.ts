import { formatCents, teamData } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let creditor: string;
let reference = 82_000;
let cheque = 8_000_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const read = async (as: string, period = 'day') => {
  const answer = await test.call('GET', `/staff/team?period=${period}`, { as });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return teamData.parse(answer.body);
};
const makeCase = async (officer: string | null, cents: number) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Débiteur ${(reference += 1)}`]);
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'OVERDUE') RETURNING id",
    [`LGR-2026-${reference}`, creditor, debtor!.id, officer],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', current_date - 75, current_date - 45, $3, $3)",
    [made!.id, creditor, cents],
  );
  return made!.id;
};
/** A cheque received `ago` days ago. */
const pay = (id: string, cents: number, ago: number) =>
  rows(
    `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, cheque_number, bank, recorded_by)
       VALUES ($1, $2, 'CHEQUE', $3, 'RECEIVED', (now() AT TIME ZONE 'Europe/Paris')::date - $4::int, $5, 'BNP', $6) RETURNING id)
     INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', $3 FROM p`,
    [id, creditor, cents, ago, String((cheque += 1)), test.s.manager],
  );

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Équipe Delta') RETURNING id"))[0]!.id;
  // Other tests of the file set left cases to nobody here: only what this one adds is compared.
  const first = await makeCase(test.s.officerB, 100_000);
  await pay(first, 1_000, 0);
  await pay(first, 2_000, 3);
  await pay(first, 4_000, 20);
  await pay(first, 8_000, 45);
  await makeCase(test.s.officerB, 50_000);
  // A case of the Director, paid today: the manager reads nothing of it, and it is nobody's line.
  await pay(await makeCase(test.s.director, 300_000), 9_000, 0);
});
afterAll(() => test.stop());

describe('the activity of the team', () => {
  it('gives to those who steer the portfolio of each one and what was cashed on it over the period', async () => {
    const before = (await read('director')).agents.map((agent) => agent.id);
    expect(before).toEqual(expect.arrayContaining([test.s.manager, test.s.officerA, test.s.officerB]));
    // Every colleague but the Developers (02/01/2027).
    expect(before).toContain(test.s.director);
    expect(before).not.toContain(test.s.developer);
    const [{ held }] = (await rows<{ held: number }>(
      'SELECT coalesce(sum(i.principal_cents - i.principal_paid_cents), 0)::int AS held FROM case_invoices i JOIN cases c ON c.id = i.case_id WHERE c.officer_id = $1 AND c.closed_on IS NULL',
      [test.s.officerB],
    )) as [{ held: number }];
    for (const as of ['director', 'manager', 'managerAlone']) {
      const cashed = async (period: string) => (await read(as, period)).agents.find((agent) => agent.id === test.s.officerB)!.cashed;
      expect(await cashed('day')).toBe(1_000);
      expect(await cashed('week')).toBe(3_000);
      expect(await cashed('month')).toBe(7_000);
      // What the Director holds and cashed is on their own line, which the manager never reads.
      const data = await read(as, 'month');
      const director = data.agents.find((item) => item.id === test.s.director);
      if (as === 'director') expect(director).toMatchObject({ cashed: 9_000, roleLabel: 'Directeur' });
      else expect(director).toBeUndefined();
      expect(data.agents.map((item) => item.id)).not.toContain(test.s.developer);
      expect(data.agents.find((item) => item.id === test.s.manager)).toMatchObject({ cashed: 0 });
      expect((await test.call('GET', '/staff/team', { as })).body).toEqual(JSON.parse(JSON.stringify(await read(as, 'day'))));
      // An unknown period is refused.
      expect((await test.call('GET', '/staff/team?period=siecle', { as })).status).toBe(422);
      const agent = (await read(as)).agents.find((item) => item.id === test.s.officerB)!;
      expect(agent.book).toContain(formatCents(held));
      expect(agent.scope).toContain('Équipe Delta');
      expect(agent.roleLabel).toBe('Gestionnaire de créances');
    }
  });

  it('invents nothing of what the telephony will say', async () => {
    const data = await read('manager', 'month');
    expect(data).toMatchObject({ telephony: false, calls: [], callsTotal: 0, alerts: [], promises: true });
    expect(data.summary).toBeUndefined();
    for (const agent of data.agents)
      expect(agent).toMatchObject({ presence: 'AWAY', status: '—', calls: 0, goal: 0, reached: 0, average: '—', live: null, hours: [] });
  });

  it('counts the promises each one obtained, by call sheet or payment plan, and how many of those due were kept', async () => {
    const promise = (id: string, cents: number, madeAgo: number, dueIn: number) =>
      rows(
        `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
         SELECT id, creditor_id, 'OUTBOUND', $2, now() - make_interval(days => $4::int), now() - make_interval(days => $4::int), 'PROMISE_TO_PAY', 'PROMESSE', $3,
           (now() AT TIME ZONE 'Europe/Paris')::date + $5::int, 'TRANSFER', now() - make_interval(days => $4::int) FROM cases WHERE id = $1`,
        [id, test.s.officerA, cents, madeAgo, dueIn],
      );
    const plan = (id: string, cents: number, status: string, dueIn: number) =>
      rows(
        `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
         SELECT id, creditor_id, $3, 6, 'TRANSFER', (now() AT TIME ZONE 'Europe/Paris')::date + $5::int, $4::plan_status, 6, false, $2 FROM cases WHERE id = $1`,
        [id, test.s.officerA, cents, status, dueIn],
      );
    const before = (await read('director', 'month')).agents.find((agent) => agent.id === test.s.officerA)!;
    expect(before).toMatchObject({ promises: 0, promisedAmount: 0, kept: null });

    // Kept: paid in full between the call and the promised day.
    const paid = await makeCase(test.s.officerA, 90_000);
    await promise(paid, 50_000, 10, -5);
    await pay(paid, 50_000, 7);
    // Not kept: nothing came.
    await promise(await makeCase(test.s.officerA, 90_000), 30_000, 12, -2);
    // Made today, due later: counted, not yet kept or not.
    await promise(await makeCase(test.s.officerA, 90_000), 20_000, 0, 10);
    // A plan that runs (kept), one in default (not kept), one waiting for its agreements (unknown), one refused (none).
    await plan(await makeCase(test.s.officerA, 90_000), 60_000, 'ACTIVE', -3);
    await plan(await makeCase(test.s.officerA, 90_000), 40_000, 'DEFAULT', -4);
    await plan(await makeCase(test.s.officerA, 90_000), 10_000, 'WAITING_CREDITOR', -1);
    await plan(await makeCase(test.s.officerA, 90_000), 99_000, 'REFUSED', -1);

    const month = await read('manager', 'month');
    const officer = month.agents.find((agent) => agent.id === test.s.officerA)!;
    expect(officer).toMatchObject({ promises: 6, promisedAmount: 210_000, kept: 50 });
    expect(month.promisesKept).toBe(50);
    // The day: what was obtained today only; kept is read on the 30 days, whatever the period.
    const day = (await read('director', 'day')).agents.find((agent) => agent.id === test.s.officerA)!;
    expect(day).toMatchObject({ promises: 4, promisedAmount: 130_000, kept: 50 });
    // Nobody else's line moved.
    expect(month.agents.find((agent) => agent.id === test.s.officerB)).toMatchObject({ promises: 0, kept: null });
    // The file says the promises, and still no call.
    const file = await test.call('GET', '/staff/team/export?period=month&format=csv', { as: 'director' });
    const csv = new TextDecoder().decode(file.body as Uint8Array);
    const header = csv.replace(/^\uFEFF/u, '').split(/\r?\n/u)[0]!;
    expect(header).toContain('Promesses;Montant promis (€)');
    expect(header).not.toContain('Appels');
  });

  it('gives the monthly goal of collections when the firm typed one', async () => {
    expect((await read('director')).cashGoal).toBeNull();
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', ['firm.regles.monthly-goal', '40 000', test.s.director]);
    expect((await read('manager')).cashGoal).toBe(4_000_000);
  });

  it('is refused to an officer, and to whoever announces a role PostgreSQL does not know them', async () => {
    expect((await test.call('GET', '/staff/team', { as: 'developer' })).status).toBe(200);
    for (const as of ['officerA', 'officerB', 'liar', 'partnerA']) expect((await test.call('GET', '/staff/team', { as })).status, as).toBe(403);
    expect((await test.call('GET', '/staff/team', {})).status).toBe(401);
  });
});
