import { caseDetail, caseList } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker } from '../../../test/worker';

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

describe('the status drawn from the invoices still owed (27/12/2026)', () => {
  let invoice = 0;
  const add = async (id: string, state = 'TO_PROCESS', due = '2026-01-31') => {
    invoice += 1;
    const [made] = await rows<{ id: string }>(
      `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, state)
       VALUES ($1, $2, $3, '2026-01-01', $4, 10000, 10000, $5::invoice_state) RETURNING id`,
      [id, test.s.creditorA, `ST-${reference}-${invoice}`, due, state],
    );
    return made!.id;
  };
  const become = (invoiceId: string, state: string) => rows('UPDATE case_invoices SET state = $2::invoice_state WHERE id = $1', [invoiceId, state]);
  const inTab = async (id: string, tab: string) => {
    const search = await test.call('POST', `/staff/cases/search?creditor=all&status=${tab}&officer=all`, { as: 'officerA', body: { query: '' } });
    return caseList.parse(search.body).items.some((item) => item.id === id);
  };

  it('shows the weightiest: disputed, then a plan, then a promise, and finds it in its tab', async () => {
    const { id } = await make('REMINDER');
    await add(id);
    const promised = await add(id, 'PROMISE');
    expect(await shown(id)).toEqual(['PROMISE', 'Promesse']);
    const planned = await add(id, 'PLAN');
    expect(await shown(id)).toEqual(['PLAN', 'Échéancier']);
    expect(await inTab(id, 'promise')).toBe(true);
    const disputed = await add(id, 'DISPUTED');
    expect(await shown(id)).toEqual(['DISPUTE', 'Contesté']);
    expect([await inTab(id, 'dispute'), await inTab(id, 'promise')]).toEqual([true, false]);
    // Shown only: nothing of the case changed.
    expect(await stored(id)).toBe('REMINDER');
    for (const one of [disputed, planned, promised]) await become(one, 'IN_PROGRESS');
    expect(await shown(id)).toEqual(['REMINDER', 'En relance']);
  });

  it('leaves out an invoice no longer owed', async () => {
    const { id } = await make('REMINDER');
    await add(id);
    const promised = await add(id, 'PROMISE');
    await become(promised, 'CREDITED');
    expect(await shown(id)).toEqual(['REMINDER', 'En relance']);
  });

  it('stays « Nouveau » until something was done, then « En retard » once past due', async () => {
    const { id } = await make('NEW');
    const first = await add(id);
    expect(await shown(id)).toEqual(['NEW', 'Nouveau']);
    await become(first, 'IN_PROGRESS');
    expect(await shown(id)).toEqual(['OVERDUE', 'En retard']);
    await rows("UPDATE case_invoices SET due_on = '2099-12-31' WHERE id = $1", [first]);
    expect(await shown(id)).toEqual(['NEW', 'Nouveau']);
  });

  const send = async (id: string, template: string) => {
    const [line] = await rows<{ id: string }>(
      "INSERT INTO sendings (case_id, creditor_id, channel, template, created_by) VALUES ($1, $2, 'REGISTERED_LETTER', $3, $4) RETURNING id",
      [id, test.s.creditorA, template, test.s.officerA],
    );
    await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [line!.id]);
    return () => rows("UPDATE sendings SET status = 'SENT', sent_at = now() WHERE id = $1", [line!.id]);
  };
  const stateOf = async (invoiceId: string) => (await rows<{ state: string }>('SELECT state FROM case_invoices WHERE id = $1', [invoiceId]))[0]?.state;

  it('becomes « En relance » and its invoices « En cours de traitement » once a reminder left, then « Mise en demeure » (02/01/2027)', async () => {
    const { id } = await make('OVERDUE');
    const [waiting, copy] = [await add(id), await add(id, 'DUPLICATE_REQUEST')];
    await (
      await send(id, 'PAYMENT_PLAN')
    )();
    expect([await shown(id), await stateOf(waiting)]).toEqual([['OVERDUE', 'En retard'], 'TO_PROCESS']);
    const leave = await send(id, 'FRIENDLY');
    expect(await shown(id)).toEqual(['OVERDUE', 'En retard']);
    await leave();
    expect(await shown(id)).toEqual(['REMINDER', 'En relance']);
    // What the team said of an invoice stays.
    expect([await stateOf(waiting), await stateOf(copy)]).toEqual(['IN_PROGRESS', 'DUPLICATE_REQUEST']);
    expect(await inTab(id, 'reminder')).toBe(true);
    await rows('UPDATE cases SET formal_notice_on = current_date WHERE id = $1', [id]);
    expect(await shown(id)).toEqual(['FORMAL_NOTICE', 'Mise en demeure']);
  });

  it('leaves a promise the day after its day, but not one given by hand since (02/01/2027)', async () => {
    const worker = startMailWorker(test);
    onTestFinished(() => worker.stop());
    const follow = () => worker.asWorker((tx) => tx.$queryRaw`SELECT app.end_passed_promises()`);
    const promise = (id: string, day: string) =>
      rows(
        `INSERT INTO calls (case_id, creditor_id, direction, phone, taken_by, outcome, tcx_code, promise_cents, promise_on, promise_method, qualified_at)
         VALUES ($1, $2, 'OUTBOUND', '0472184590', $3, 'PROMISE_TO_PAY', 'PROMESSE', 10000, ${day}, 'TRANSFER', now() - interval '5 days')`,
        [id, test.s.creditorA, test.s.officerA],
      );
    const { id } = await make('OVERDUE');
    const invoiceId = await add(id);
    await promise(id, "(now() AT TIME ZONE 'Europe/Paris')::date");
    expect(await stateOf(invoiceId)).toBe('PROMISE');
    await follow();
    expect(await shown(id)).toEqual(['PROMISE', 'Promesse']);
    const late = await make('OVERDUE');
    const lateInvoice = await add(late.id);
    await promise(late.id, "(now() AT TIME ZONE 'Europe/Paris')::date - 2");
    await follow();
    expect([await shown(late.id), await stateOf(lateInvoice)]).toEqual([['OVERDUE', 'En retard'], 'IN_PROGRESS']);
    expect((await test.call('PUT', `/staff/cases/${late.id}/invoices/${lateInvoice}/state`, { as: 'officerA', body: { state: 'PROMISE' } })).status).toBe(204);
    await follow();
    expect(await stateOf(lateInvoice)).toBe('PROMISE');
  });

  it('comes after a suspension, a litigation and a procedure, and only a dispute of the whole case can be lifted', async () => {
    const { id } = await make('OVERDUE');
    await add(id, 'DISPUTED');
    const held = async () => caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body).disputeHeld;
    expect([await shown(id), await held()]).toEqual([['DISPUTE', 'Contesté'], false]);
    expect(await post('officerA', id, 'dispute/lift', { reason: 'Contestation non fondée' })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect((await post('officerA', id, 'hold', { reason: 'Geste commercial en cours' })).status).toBe(204);
    expect(await shown(id)).toEqual(['ON_HOLD', 'Suspendu']);
    await rows("UPDATE cases SET status = 'LITIGATION' WHERE id = $1", [id]);
    expect(await shown(id)).toEqual(['LITIGATION', 'Contentieux']);
    await rows("UPDATE cases SET status = 'DISPUTE' WHERE id = $1", [id]);
    expect(await held()).toBe(true);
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
