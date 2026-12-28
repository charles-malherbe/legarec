import { dashboard } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let creditor: string;
let reference = 80_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const read = async (as: string) => dashboard.parse((await test.call('GET', `/staff/dashboard?creditor=${creditor}`, { as })).body);
/** A case 45 days late, held by `officer`. */
const makeCase = async (officer: string | null, cents: number, status = 'OVERDUE') => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Débiteur ${(reference += 1)}`]);
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, $5) RETURNING id',
    [`LGR-2026-${reference}`, creditor, debtor!.id, officer, status],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', current_date - 75, current_date - 45, $3, $3)",
    [made!.id, creditor, cents],
  );
  return made!.id;
};

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Tableau Delta') RETURNING id"))[0]!.id;
});
afterAll(() => test.stop());

describe('the dashboard', () => {
  it('counts for each one the cases PostgreSQL lets them read', async () => {
    const mine = await makeCase(test.s.officerA, 100_000);
    const other = await makeCase(test.s.officerB, 50_000);
    await makeCase(null, 25_000);
    const officer = await read('officerA');
    expect(officer).toMatchObject({ scope: 'PERSONAL', outstanding: 100_000, overdue30: 100_000, team: [] });
    // Each priority opens its case file, at its address in the espace.
    expect(officer.priorities.map((item) => item.href)).toEqual([`/debiteurs/${mine}`]);
    // What happened in a case opens it too, and nothing is told of the case of someone else.
    await rows(
      "INSERT INTO case_events (case_id, creditor_id, kind, title, actor_kind, actor_label) VALUES ($1, $2, 'NOTE', 'Note du tableau', 'STAFF', 'Alba Test'), ($3, $2, 'NOTE', 'Note d’un autre', 'STAFF', 'Alba Test')",
      [mine, creditor, other],
    );
    const told = (await read('officerA')).feed.filter((item) => item.text.startsWith('Note '));
    expect(told.map((item) => [item.text, item.href])).toEqual([['Note du tableau', `/debiteurs/${mine}`]]);
    const manager = await read('manager');
    expect(manager).toMatchObject({ scope: 'TEAM', outstanding: 175_000 });
    expect(manager.aging.find((item) => item.label === '31 – 60 j')).toMatchObject({ amount: 175_000, percent: 100 });
    expect((await read('director')).scope).toBe('GLOBAL');
    // The Developer sees it as the Director (19/12/2026).
    expect((await read('developer')).scope).toBe('GLOBAL');
  });

  it('writes the names of the priorities as in the lists, whatever the capitals typed (22/12/2026)', async () => {
    const titles = new Map([
      ['MATÉRIAUX DU RHÔNE SARL', 'Matériaux du Rhône SARL'],
      ['garage valmont sas', 'Garage Valmont SAS'],
      ['Bâtiplus SAS', 'Bâtiplus SAS'],
    ]);
    const made = new Map<string, string>();
    for (const [typed, shown] of titles) {
      const id = await makeCase(test.s.officerA, 10_000);
      await rows('UPDATE debtors SET name = $1 WHERE id = (SELECT debtor_id FROM cases WHERE id = $2)', [typed, id]);
      made.set(`call:${id}`, shown);
    }
    const person = await makeCase(test.s.officerA, 10_000);
    await rows("UPDATE debtors SET name = 'paul meunier', kind = 'INDIVIDUAL' WHERE id = (SELECT debtor_id FROM cases WHERE id = $1)", [person]);
    made.set(`call:${person}`, 'Paul MEUNIER');
    const { priorities } = await read('officerA');
    expect(Object.fromEntries(priorities.filter((item) => made.has(item.id)).map((item) => [item.id, item.title]))).toEqual(Object.fromEntries(made));
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = ANY($1)", [[...made.keys()].map((key) => key.slice(5))]);
  });

  it('draws no goal while the firm has typed none', async () => {
    const data = await read('manager');
    expect(data.monthlyTarget).toBe(0);
    expect(data.periods.month.targetRatio).toBeNull();
  });

  it('keeps what one marked done for them alone, and refuses a case they do not read', async () => {
    const theirs = await makeCase(test.s.officerA, 10_000, 'DISPUTE');
    const id = `dispute:${theirs}`;
    const mark = (as: string, done: boolean) =>
      test.call('PUT', `/staff/dashboard/priorities/${id}`, { as, body: { done }, headers: { 'idempotency-key': randomUUID() } });
    expect((await mark('officerA', true)).status).toBe(204);
    expect((await read('officerA')).priorities.find((item) => item.id === id)?.done).toBe(true);
    expect((await mark('officerB', true)).status).toBe(404);
    expect((await mark('officerA', false)).status).toBe(204);
    expect((await read('officerA')).priorities.find((item) => item.id === id)?.done).toBe(false);
  });
});
