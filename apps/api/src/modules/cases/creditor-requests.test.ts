import { caseDetail } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let worker: MailWorker;
const CREDITOR = 'compta@creancier-a.example';
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const ask = (as: string, body: Record<string, unknown> = {}, id = test.s.cases.ofA) =>
  test.call('POST', `/staff/cases/${id}/creditor-requests`, {
    as,
    body: { topic: 'MISSING_ATTACHMENT', text: 'Pouvez-vous nous transmettre le bon de livraison de la facture F-1 ?', to: CREDITOR, ...body },
    headers: { 'idempotency-key': randomUUID() },
  });

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  // The claims officer A has their mailbox at OVH, made from the screen.
  await rows("UPDATE users SET email = 'alba@legarec.fr' WHERE id = $1", [test.s.officerA]);
  const made = await test.call('POST', '/staff/mailboxes', {
    as: 'director',
    body: { local: 'alba', holderId: test.s.officerA, sizeMb: 5000 },
    headers: { 'idempotency-key': randomUUID() },
  });
  expect(made.status).toBe(200);
  await worker.run();
  await worker.run();
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('a request to the creditor from the case', () => {
  it('needs a contact of the creditor, shown on the case', async () => {
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${test.s.cases.ofA}`, { as: 'officerA' })).body).creditorContact).toBeNull();
    expect((await ask('officerA')).body).toEqual({ code: 'NO_CREDITOR_CONTACT' });
    await rows(
      "INSERT INTO creditor_contacts (creditor_id, name, email, is_main) VALUES ($1, 'Sophie Martin', $2, true), ($1, 'Autre', 'autre@creancier-a.example', false)",
      [test.s.creditorA, CREDITOR],
    );
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${test.s.cases.ofA}`, { as: 'officerA' })).body).creditorContact).toEqual({
      name: 'Sophie Martin',
      email: CREDITOR,
    });
  });

  it('leaves from the mailbox of the colleague to the main contact of the creditor, and the history says it', async () => {
    // Another address than the one confirmed: nothing leaves.
    expect((await ask('officerA', { to: 'autre@creancier-a.example' })).body).toEqual({ code: 'CHANGED' });
    expect((await ask('officerA', { text: ' ' })).status).toBe(422);
    expect((await ask('officerA')).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.at(-1)!;
    expect(sent.address).toBe('alba@legarec.fr');
    expect(sent.mail).toMatchObject({ to: CREDITOR, subject: 'Dossier LGR-2026-00001 : pièce manquante' });
    expect(sent.mail.html).toContain('bon de livraison');
    expect(worker.simulated).toEqual([]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'CREDITOR_REQUEST'", [test.s.cases.ofA])).toEqual([
      { title: 'Demande au créancier', detail: 'Pièce manquante' },
    ]);
  });

  it('is refused without a mailbox, and to whoever does not act on the case', async () => {
    // The manager acts on the case but has no mailbox at OVH: never through Resend.
    expect((await ask('manager', { topic: 'PLAN_AGREEMENT' })).body).toEqual({ code: 'NO_MAILBOX' });
    expect((await ask('officerB')).status).toBe(404);
    expect((await ask('director')).status).toBe(403);
    expect((await ask('developer')).status).toBe(403);
  });
});
