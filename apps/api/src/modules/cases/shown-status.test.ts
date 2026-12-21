import { caseDetail, caseList } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
let reference = 86_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const post = (as: string, id: string, path: string, body?: object) =>
  test.call('POST', `/staff/cases/${id}/${path}`, { as, body, headers: { 'idempotency-key': randomUUID() } });
const make = async (status = 'OVERDUE', address: string | null = '1 rue des Artisans') => {
  const siren = String(700_000_000 + (reference += 1));
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', $1, $2) RETURNING id", [
    `Montré ${reference}`,
    siren,
  ]);
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, debtor_address) VALUES ($1, $2, $3, $4, $5::case_status, $6) RETURNING id',
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, test.s.officerA, status, address],
  );
  return { id: made!.id, siren };
};
const contact = (id: string, status: string) =>
  rows(
    `INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary, invalidated_at)
     VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'CREDITOR', $4::contact_status, false, CASE WHEN $4 = 'INVALID' THEN now() END)`,
    [id, test.s.creditorA, `c-${randomUUID().slice(0, 8)}@resend.dev`, status],
  );
const shown = async (id: string) => {
  const detail = caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body);
  return [detail.status, detail.statusLabel];
};
const stored = async (id: string) => (await rows<{ status: string }>('SELECT status FROM cases WHERE id = $1', [id]))[0]?.status;

beforeAll(async () => {
  test = await startApp();
});
afterAll(async () => {
  await test.stop();
});

describe('the status a case is shown with (21/12/2026)', () => {
  it('is « Injoignable » once every contact failed and letters come back, and its own again with a new contact', async () => {
    const { id } = await make();
    // Nothing typed yet: not unreachable.
    expect(await shown(id)).toEqual(['OVERDUE', 'En retard']);
    await contact(id, 'INVALID');
    // Its address still stands: a letter may leave.
    expect(await shown(id)).toEqual(['OVERDUE', 'En retard']);
    await rows("UPDATE cases SET debtor_address = '' WHERE id = $1", [id]);
    expect(await shown(id)).toEqual(['UNREACHABLE', 'Injoignable']);
    expect(await stored(id)).toBe('OVERDUE');
    const list = caseList.parse(
      (await test.call('POST', '/staff/cases/search?creditor=all&status=dispute&officer=all', { as: 'officerA', body: { query: '' } })).body,
    );
    expect(list.items.map((item) => item.id)).toContain(id);
    await contact(id, 'UNVERIFIED');
    expect(await shown(id)).toEqual(['OVERDUE', 'En retard']);
  });

  it('is « Procédure collective » while a notice of the BODACC is not lifted, but in litigation', async () => {
    const { id, siren } = await make('REMINDER');
    await rows(
      `INSERT INTO insolvency_notices (siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url)
       VALUES ($1, 'B202699000861', 'ANNOUNCEMENT', '2026-12-04', 'OPENING', 'OPENING_RECOVERY', '2026-12-01', 'Tribunal de commerce de Lyon',
         'https://www.bodacc.fr/pages/annonces-commerciales-detail/?q.id=id:B202699000861')`,
      [siren],
    );
    expect(await shown(id)).toEqual(['INSOLVENCY', 'Procédure collective']);
    await rows("UPDATE cases SET status = 'LITIGATION' WHERE id = $1", [id]);
    expect(await shown(id)).toEqual(['LITIGATION', 'Contentieux']);
  });
});

describe('« Suspendre à la demande du créancier » (21/12/2026)', () => {
  it('holds the case, then gives back its status, each in its history', async () => {
    const { id } = await make('FORMAL_NOTICE');
    expect((await post('officerA', id, 'hold', { reason: 'Parce que' })).status).toBe(422);
    expect((await post('officerB', id, 'hold', { reason: 'Geste commercial en cours' })).status).toBe(404);
    expect((await post('director', id, 'hold', { reason: 'Geste commercial en cours' })).status).toBe(403);
    expect((await post('officerA', id, 'hold', { reason: 'Geste commercial en cours' })).status).toBe(204);
    expect(await shown(id)).toEqual(['ON_HOLD', 'Suspendu']);
    expect(await post('officerA', id, 'hold', { reason: 'Geste commercial en cours' })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect((await post('officerA', id, 'hold/lift')).status).toBe(204);
    expect(await shown(id)).toEqual(['FORMAL_NOTICE', 'Mise en demeure']);
    expect(
      await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind IN ('CASE_HELD', 'CASE_RESUMED') ORDER BY occurred_at, id", [id]),
    ).toEqual([
      { title: 'Dossier suspendu à la demande du créancier', detail: 'Geste commercial en cours' },
      { title: 'Recouvrement repris', detail: null },
    ]);
  });

  it('comes back after a dispute noted meanwhile, and ends with a litigation', async () => {
    const { id } = await make('REMINDER');
    expect((await post('officerA', id, 'hold', { reason: 'Vérification par le créancier' })).status).toBe(204);
    await rows("UPDATE cases SET status = 'DISPUTE' WHERE id = $1", [id]);
    expect((await post('officerA', id, 'dispute/lift', { reason: 'Contestation non fondée' })).status).toBe(204);
    expect(await stored(id)).toBe('ON_HOLD');
    await rows("UPDATE cases SET status = 'LITIGATION' WHERE id = $1", [id]);
    expect(await rows('SELECT status_before_hold FROM cases WHERE id = $1', [id])).toEqual([{ status_before_hold: null }]);
  });
});
