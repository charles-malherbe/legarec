import { activityStart, memberActivity, workedDays, type MemberActivity } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { dayOf } from '../../platform/format';

let test: TestApp;
let held: string;
let creditor: string;
const today = dayOf(new Date());
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const read = async (as: string, path = '/staff/account/activity'): Promise<MemberActivity> => {
  const answer = await test.call('GET', path, { as });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return memberActivity.parse(answer.body);
};
const sum = (data: MemberActivity, kind: 'calls' | 'reminders' | 'messages' | 'payments') => data.days.reduce((total, day) => total + day[kind], 0);
const goal = (data: MemberActivity, id: string) => data.goals.find((item) => item.id === id);
const makeCase = async (officer: string, reference: string) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Débiteur ${reference}`]);
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'OVERDUE') RETURNING id",
    [reference, creditor, debtor!.id, officer],
  );
  return made!.id;
};
const pay = (id: string, cents: number, number: string, by: string) =>
  rows(
    `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, cheque_number, bank, recorded_by)
       VALUES ($1, $2, 'CHEQUE', $3, 'RECEIVED', $4::date, $5, 'BNP', $6) RETURNING id)
     INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', $3 FROM p`,
    [id, creditor, cents, today, number, by],
  );
/** A promise of payment, made `ago` days ago for the day before yesterday. */
const promise = (id: string, by: string, ago: number) =>
  rows(
    `INSERT INTO calls (case_id, creditor_id, direction, taken_by, started_at, ended_at, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
     SELECT id, creditor_id, 'OUTBOUND', $2, now() - make_interval(days => $3::int), now() - make_interval(days => $3::int), 'PROMISE_TO_PAY', 'PROMESSE', 5000,
       $4::date - 2, 'TRANSFER', now() - make_interval(days => $3::int) FROM cases WHERE id = $1`,
    [id, by, ago, today],
  );

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Activité Delta') RETURNING id"))[0]!.id;
  held = await makeCase(test.s.officerB, 'LGR-2026-83001');
});
afterAll(() => test.stop());

describe('the activity of a collaborator', () => {
  it('counts day by day what one did oneself, over the last weeks', async () => {
    const before = await read('officerB');
    expect(before).toMatchObject({ from: activityStart(today), to: today });
    await promise(held, test.s.officerB, 5);
    await promise(held, test.s.officerB, 300);
    await promise(held, test.s.manager, 5);
    await pay(held, 1_500, '8300001', test.s.officerB);
    const after = await read('officerB');
    // The call of the manager is theirs, that of 300 days ago is out of the weeks shown.
    expect(sum(after, 'calls') - sum(before, 'calls')).toBe(1);
    expect(sum(after, 'payments') - sum(before, 'payments')).toBe(1);
    expect(after.days.map((item) => item.day)).toEqual([...after.days.map((item) => item.day)].sort());
    expect(after.days.find((item) => item.day === today)!.payments).toBeGreaterThan(0);
    // The sheet says the same to whoever steers.
    for (const as of ['director', 'manager']) expect(await read(as, `/staff/members/${test.s.officerB}/activity`)).toEqual(after);
  });

  it('compares to the goals set, and shows none otherwise', async () => {
    const without = await read('officerB');
    expect(without.goals.map((item) => item.id)).toEqual(['promises']);
    expect(goal(without, 'promises')).toMatchObject({ done: 0, goal: 2, percent: 0 });
    for (const [key, value] of [
      ['monthly-goal', '30'],
      ['call-goal', '10'],
    ])
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [`firm.regles.${key}`, value, test.s.director]);
    const data = await read('officerB');
    expect(goal(data, 'cashed')).toEqual({ id: 'cashed', done: 1_500, goal: 3_000, percent: 50 });
    if (workedDays(today) > 0) expect(goal(data, 'calls')!.goal).toBe(10 * workedDays(today));
    await rows("DELETE FROM settings WHERE key IN ('firm.regles.monthly-goal', 'firm.regles.call-goal')");
  });

  it('leaves out what the reader may not read', async () => {
    // Recorded by the manager on a case of the Director, which the manager does not read.
    const secret = await makeCase(test.s.director, 'LGR-2026-83002');
    const before = await read('manager');
    await pay(secret, 1_000, '8300002', test.s.manager);
    expect(await read('manager')).toEqual(before);
    const seen = await read('director', `/staff/members/${test.s.manager}/activity`);
    expect(sum(seen, 'payments')).toBe(sum(before, 'payments') + 1);
  });

  it('follows the officers and the manager alone', async () => {
    for (const id of [test.s.director, test.s.developer, test.s.partnerA, randomUUID()])
      expect((await test.call('GET', `/staff/members/${id}/activity`, { as: 'director' })).status, id).toBe(404);
    expect((await test.call('GET', `/staff/members/${test.s.officerA}/activity`, { as: 'officerA' })).status).toBe(403);
  });
});
