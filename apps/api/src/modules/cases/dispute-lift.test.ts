import { caseDetail } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let reference = 81_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const lift = (as: string, id: string, reason: string = 'Contestation non fondée') =>
  test.call('POST', `/staff/cases/${id}/dispute/lift`, { as, body: { reason }, headers: { 'idempotency-key': randomUUID() } });
const staff = (userId: string, role: 'CLAIMS_OFFICER' | 'COLLECTION_MANAGER') => ({ kind: 'staff' as const, userId, role, delegations: [] });
/** A case of `officer` in dispute. */
const disputed = async (officer: string | null, status = 'DISPUTE') => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Litige ${(reference += 1)}`]);
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, $5::case_status) RETURNING id',
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, officer, status],
  );
  return made!.id;
};
const stateOf = async (id: string) => (await rows<{ status: string; version: number }>('SELECT status, version FROM cases WHERE id = $1', [id]))[0];
const lines = (id: string) =>
  rows<{ kind: string; title: string; detail: string | null; tone: string; visible_to_creditor: boolean }>(
    "SELECT kind, title, detail, tone, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'DISPUTE_LIFTED'",
    [id],
  );

beforeAll(async () => {
  test = await startApp();
});
afterAll(async () => {
  await test.stop();
});

describe('« Lever la contestation » (question 305)', () => {
  it('gives a case in dispute back to « En relance », with its reason in the history, unseen by the creditor', async () => {
    const id = await disputed(test.s.officerA);
    const before = await stateOf(id);
    expect((await lift('officerA', id, 'Avoir reçu du créancier')).status).toBe(204);
    expect(await stateOf(id)).toEqual({ status: 'REMINDER', version: before!.version + 1 });
    expect(await lines(id)).toEqual([
      { kind: 'DISPUTE_LIFTED', title: 'Contestation levée', detail: 'Avoir reçu du créancier', tone: 'success', visible_to_creditor: false },
    ]);
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body).status).toBe('REMINDER');
    // Lifted already: what the confirmation showed no longer holds, nothing more is written.
    expect(await lift('officerA', id)).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect(await lines(id)).toHaveLength(1);
  });

  it('takes a reason of the list only, and never a litigation nor a closed case', async () => {
    const id = await disputed(test.s.officerA);
    expect(await lift('officerA', id, 'Le débiteur a promis')).toMatchObject({ status: 422 });
    const litigation = await disputed(test.s.officerA, 'LITIGATION');
    expect(await lift('officerA', litigation)).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    await rows("UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1", [id]);
    expect(await lift('officerA', id)).toMatchObject({ status: 409, body: { code: 'CASE_CLOSED' } });
    for (const made of [id, litigation]) expect(await lines(made)).toEqual([]);
  });

  it('is acted by whoever acts on the case: the manager on the cases of the officers, the Director on theirs only', async () => {
    const ofA = await disputed(test.s.officerA);
    expect((await lift('officerB', ofA)).status).toBe(404);
    expect((await lift('director', ofA)).status).toBe(403);
    expect((await lift('manager', ofA)).status).toBe(204);
    const ofDirector = await disputed(test.s.director);
    expect((await lift('director', ofDirector)).status).toBe(204);
  });

  it('is checked again by PostgreSQL: a reason of the list, on a case in dispute one acts on', async () => {
    const id = await disputed(test.s.officerA);
    await expect(
      test.pool.run(staff(test.s.officerB, 'CLAIMS_OFFICER'), (tx) => tx.$executeRaw`SELECT app.lift_dispute(${id}::uuid, 'Contestation non fondée')`),
    ).rejects.toThrow();
    const officer = staff(test.s.officerA, 'CLAIMS_OFFICER');
    await expect(test.pool.run(officer, (tx) => tx.$executeRaw`SELECT app.lift_dispute(${id}::uuid, 'Texte libre')`)).rejects.toThrow();
    expect((await stateOf(id))?.status).toBe('DISPUTE');
    await test.pool.run(officer, (tx) => tx.$executeRaw`SELECT app.lift_dispute(${id}::uuid, 'Accord trouvé avec le débiteur')`);
    expect((await stateOf(id))?.status).toBe('REMINDER');
    // Twice: the case is no longer in dispute.
    await expect(test.pool.run(officer, (tx) => tx.$executeRaw`SELECT app.lift_dispute(${id}::uuid, 'Accord trouvé avec le débiteur')`)).rejects.toThrow();
  });
});
