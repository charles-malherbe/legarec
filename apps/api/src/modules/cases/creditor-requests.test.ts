import { caseDetail, firmGroups, portalRequests } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { PLACEHOLDER } from '../../platform/pdf/pdf';

let test: TestApp;
let worker: MailWorker;
const TEXT = 'Pouvez-vous nous transmettre le bon de livraison de la facture F-1 ?';
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const ask = (as: string, body: Record<string, unknown> = {}, id = test.s.cases.ofA) =>
  test.call('POST', `/staff/cases/${id}/creditor-requests`, {
    as,
    body: { topic: 'MISSING_ATTACHMENT', text: TEXT, accounts: 1, ...body },
    headers: { 'idempotency-key': randomUUID() },
  });
const cancel = (as: string, request: string, cancelled = true, id = test.s.cases.ofA) =>
  test.call('PUT', `/staff/cases/${id}/creditor-requests/${request}/cancel`, { as, body: { cancelled } });
const answer = (as: string, request: string, body: Record<string, unknown> = {}) =>
  test.call('POST', `/partner/portal/requests/${request}/answer`, {
    as,
    body: { text: 'Voici le bon de livraison signé.', attachments: [], ...body },
    headers: { 'idempotency-key': randomUUID() },
  });
const detail = async (as = 'officerA', id = test.s.cases.ofA) => caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as })).body);
const listed = async (as: string) => portalRequests.parse((await test.call('GET', '/partner/portal/requests', { as })).body).items;
const PDF = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const upload = async (as: string) => {
  const sent = await test.call('POST', '/partner/portal/attachments', { as, file: PDF, headers: { 'content-type': 'application/pdf' } });
  expect(sent.status).toBe(200);
  return (sent.body as { id: string }).id;
};
/** The request just asked on a case. */
const latest = async (id = test.s.cases.ofA) =>
  (await rows<{ id: string }>('SELECT id FROM creditor_requests WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1', [id]))[0]!.id;

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  // Nothing between brackets in the messages: the values of the firm are given.
  const fields = firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')!
    .blocks.flatMap((block) => block.fields);
  for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? '')))
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
      `firm.cabinet.${field.id}`,
      ({ siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP' } as Record<string, string>)[field.id] ?? 'Valeur du cabinet',
      test.s.director,
    ]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('a request to the creditor from the case', () => {
  it('waits in the space of the creditor, each active account is told by an e-mail that says nothing of the case', async () => {
    const shown = await detail();
    expect(shown.creditorAccounts).toBe(1);
    expect(shown.creditorRequests).toEqual([]);
    // Another number of accounts than the confirmation said: nothing is asked.
    expect((await ask('officerA', { accounts: 2 })).body).toEqual({ code: 'CHANGED' });
    expect((await ask('officerA', { text: ' ' })).status).toBe(422);
    expect(await rows('SELECT 1 FROM creditor_requests')).toEqual([]);
    expect((await ask('officerA')).status).toBe(204);
    const request = await latest();
    expect(await rows("SELECT payload FROM outbox WHERE name = 'creditor-request'")).toEqual([
      { payload: { request, case: test.s.cases.ofA, recipient: test.s.partnerA } },
    ]);
    const before = worker.simulated.length;
    await worker.run();
    const sent = worker.simulated.slice(before);
    expect(sent.map((message) => [message.to, message.subject])).toEqual([['paula@exemple.test', 'Une demande du cabinet vous attend dans votre espace']]);
    expect(sent[0]!.html).toContain(`${test.config.PARTNER_PORTAL_URL}/demandes`);
    expect(sent[0]!.html).toContain('Bonjour Paula,');
    for (const secret of ['LGR-2026-00001', 'Débiteur UN', 'bon de livraison', 'Pièce manquante']) expect(sent[0]!.html).not.toContain(secret);
    expect(
      await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'CREDITOR_REQUEST'", [test.s.cases.ofA]),
    ).toEqual([{ title: 'Demande au créancier', detail: 'Pièce manquante', visible_to_creditor: false }]);
    expect((await detail()).creditorRequests).toEqual([
      {
        id: request,
        topic: 'MISSING_ATTACHMENT',
        text: TEXT,
        author: 'Alba Test',
        askedOn: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
        state: 'OPEN',
        channel: 'SPACE',
        answer: null,
      },
    ]);
  });

  it('is read by its creditor alone, who answers it once, with its own files; the officer is told', async () => {
    const request = await latest();
    expect(await listed('partnerA')).toEqual([
      expect.objectContaining({
        id: request,
        reference: 'LGR-2026-00001',
        debtor: 'Débiteur UN',
        topic: 'MISSING_ATTACHMENT',
        text: TEXT,
        state: 'OPEN',
        closed: false,
      }),
    ]);
    // Another creditor neither reads nor answers it.
    expect(await listed('partnerB')).toEqual([]);
    expect((await answer('partnerB', request)).status).toBe(404);
    // A file of another creditor, or the same file twice: nothing is recorded.
    const foreign = await upload('partnerB');
    expect((await answer('partnerA', request, { attachments: [foreign] })).body).toEqual({ code: 'CHANGED' });
    const file = await upload('partnerA');
    expect((await answer('partnerA', request, { attachments: [file, file] })).body).toEqual({ code: 'CHANGED' });
    expect((await answer('partnerA', request, { text: '' })).status).toBe(422);
    expect((await answer('partnerA', request, { attachments: [file] })).status).toBe(204);
    // Once only.
    expect((await answer('partnerA', request)).body).toEqual({ code: 'CHANGED' });
    expect(
      await rows('SELECT d.case_id, d.visible_to_debtor FROM creditor_request_attachments a JOIN documents d ON d.id = a.document_id WHERE a.request_id = $1', [
        request,
      ]),
    ).toEqual([{ case_id: test.s.cases.ofA, visible_to_debtor: false }]);
    expect(await rows("SELECT user_id, actor_id, case_id FROM notifications WHERE kind = 'CREDITOR_ANSWERED'")).toEqual([
      { user_id: test.s.officerA, actor_id: test.s.partnerA, case_id: test.s.cases.ofA },
    ]);
    expect(
      await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'CREDITOR_ANSWER'", [test.s.cases.ofA]),
    ).toEqual([{ title: 'Réponse du créancier', detail: 'Pièce manquante', visible_to_creditor: false }]);
    expect((await detail()).creditorRequests[0]!.answer).toEqual({
      text: 'Voici le bon de livraison signé.',
      author: 'Paula Test',
      on: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u),
      files: 1,
    });
    expect((await listed('partnerA'))[0]).toMatchObject({ state: 'ANSWERED', answer: { text: 'Voici le bon de livraison signé.', files: 1 } });
    const shell = await test.call('GET', '/staff/notifications', { as: 'officerA' });
    const answered = { kind: 'CREDITOR', text: 'Paula Test (Créancier) a répondu à la demande du cabinet sur le dossier de Débiteur UN' };
    expect(shell.body).toContainEqual(expect.objectContaining(answered));
    // The bell files it under the same subject as the page.
    expect((await test.call('GET', '/staff/shell', { as: 'officerA' })).body).toMatchObject({
      notifications: expect.arrayContaining([expect.objectContaining(answered)]),
    });
  });

  it('is cancelled, then opened again with « Annuler »; cancelled, nobody reads it nor answers it', async () => {
    expect((await ask('officerA', { topic: 'OTHER', text: 'Le débiteur conteste la facture F-2 : avez-vous un avoir ?' })).status).toBe(204);
    const request = await latest();
    expect((await cancel('officerA', request)).status).toBe(204);
    expect((await cancel('officerA', request)).body).toEqual({ code: 'CHANGED' });
    expect((await detail()).creditorRequests.map((item) => item.id)).not.toContain(request);
    expect((await listed('partnerA')).map((item) => item.id)).not.toContain(request);
    expect((await answer('partnerA', request)).status).toBe(404);
    // The notice queued before does not leave any more.
    const before = worker.simulated.length;
    await worker.run();
    expect(worker.simulated.length).toBe(before);
    expect(await rows("SELECT failure FROM outbox WHERE name = 'creditor-request' AND payload ->> 'request' = $1", [request])).toEqual([
      { failure: 'NOT_ALLOWED' },
    ]);
    expect((await cancel('officerA', request, false)).status).toBe(204);
    expect((await listed('partnerA')).map((item) => item.id)).toContain(request);
    // Only an open request is cancelled: one answered stays.
    expect((await answer('partnerA', request)).status).toBe(204);
    expect((await cancel('officerA', request)).body).toEqual({ code: 'CHANGED' });
  });

  it('on a case without officer, the answer is told to the collection manager', async () => {
    expect((await ask('manager', { topic: 'PLAN_AGREEMENT', text: 'Acceptez-vous 12 mensualités ?' }, test.s.cases.unassigned)).status).toBe(204);
    expect((await answer('partnerA', await latest(test.s.cases.unassigned), { text: 'Oui, nous acceptons.' })).status).toBe(204);
    expect(await rows("SELECT user_id FROM notifications WHERE kind = 'CREDITOR_ANSWERED' AND case_id = $1", [test.s.cases.unassigned])).toEqual([
      { user_id: test.s.manager },
    ]);
  });

  it('is refused to whoever does not act on the case, without an account of the creditor, and on a case closed', async () => {
    expect((await ask('officerB')).status).toBe(404);
    expect((await ask('director')).status).toBe(403);
    expect((await ask('partnerA')).status).toBe(403);
    // The Developer asks on a Director's case too (19/12/2026, « sans limite »).
    expect((await ask('developer', {}, test.s.cases.ofDirector)).status).toBe(204);
    // The Director reads the case, but changes nothing in it.
    const request = await latest();
    expect((await cancel('director', request)).status).toBe(403);
    // A space closed: nobody would read it.
    await rows('UPDATE creditors SET portal_enabled = false WHERE id = $1', [test.s.creditorB]);
    expect((await detail('officerB', test.s.cases.ofB)).creditorAccounts).toBe(0);
    expect((await ask('officerB', {}, test.s.cases.ofB)).body).toEqual({ code: 'NO_CREDITOR_ACCOUNT' });
    await rows('UPDATE creditors SET portal_enabled = true WHERE id = $1', [test.s.creditorB]);
    expect((await ask('officerB', {}, test.s.cases.ofB)).status).toBe(204);
    const open = await latest(test.s.cases.ofB);
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [test.s.cases.ofB]);
    expect((await ask('officerB', {}, test.s.cases.ofB)).body).toEqual({ code: 'CASE_CLOSED' });
    expect((await listed('partnerB'))[0]).toMatchObject({ id: open, closed: true });
    expect((await answer('partnerB', open)).body).toEqual({ code: 'CASE_CLOSED' });
    // Cancelled on a case closed, it is not opened again.
    expect((await cancel('officerB', open, true, test.s.cases.ofB)).status).toBe(204);
    expect((await cancel('officerB', open, false, test.s.cases.ofB)).body).toEqual({ code: 'CASE_CLOSED' });
    // On an officer's case, the Developer asks in his own name, without any delegation (19/12/2026); its e-mail leaves now.
    expect((await ask('developerAlone')).status).toBe(204);
    await worker.run();
  });

  it('goes with its case once anonymized, files and all', async () => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', 'Débiteur TROIS', '800000003') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-09001', $1, $2, $3) RETURNING id",
      [test.s.creditorA, debtor!.id, test.s.officerA],
    );
    expect((await ask('officerA', {}, made!.id)).status).toBe(204);
    const request = await latest(made!.id);
    expect((await answer('partnerA', request, { attachments: [await upload('partnerA')] })).status).toBe(204);
    await rows('SELECT app.forget_case($1)', [made!.id]);
    expect(await rows('SELECT 1 FROM creditor_requests WHERE case_id = $1', [made!.id])).toEqual([]);
    expect(await rows('SELECT 1 FROM creditor_request_attachments WHERE case_id = $1', [made!.id])).toEqual([]);
  });
});

describe('a creditor without any active account in its space (question 351)', () => {
  it('is asked by e-mail at the address of its main contact, with the request and the reference only, without any link', async () => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', 'Débiteur QUATRE', '800000004') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, external_reference) VALUES ('LGR-2026-09002', $1, $2, $3, 'CLI-777') RETURNING id",
      [test.s.creditorB, debtor!.id, test.s.officerB],
    );
    const id = made!.id;
    await rows('UPDATE creditors SET portal_enabled = false WHERE id = $1', [test.s.creditorB]);
    await rows('DELETE FROM creditor_contacts WHERE creditor_id = $1', [test.s.creditorB]);
    // Neither an account nor a main contact: nothing can leave.
    expect((await detail('officerB', id)).creditorContact).toBeNull();
    expect((await ask('officerB', { accounts: 0, contact: randomUUID() }, id)).body).toEqual({ code: 'NO_CREDITOR_CONTACT' });
    const [contact] = await rows<{ id: string }>(
      "INSERT INTO creditor_contacts (creditor_id, name, title, email, phone, is_main) VALUES ($1, 'Bruno Contact', 'Comptable', 'bruno@exemple.test', '', true) RETURNING id",
      [test.s.creditorB],
    );
    const shown = await detail('officerB', id);
    expect(shown.creditorAccounts).toBe(0);
    expect(shown.creditorContact).toEqual({ id: contact!.id, name: 'Bruno Contact', email: 'bruno@exemple.test' });
    // The body says the contact with 0 accounts, and only then; another contact than the confirmation said: nothing.
    expect((await ask('officerB', { accounts: 0 }, id)).status).toBe(422);
    expect((await ask('officerB', { accounts: 1, contact: contact!.id }, id)).status).toBe(422);
    expect((await ask('officerB', { accounts: 0, contact: randomUUID() }, id)).body).toEqual({ code: 'CHANGED' });
    expect((await ask('officerB', { accounts: 0, contact: 'autre' }, id)).body).toEqual({ code: 'CHANGED' });
    expect((await ask('officerB', { accounts: 1 }, id)).body).toEqual({ code: 'NO_CREDITOR_ACCOUNT' });
    expect((await ask('officerB', { accounts: 0, contact: contact!.id }, id)).status).toBe(204);
    const request = await latest(id);
    expect(await rows("SELECT payload FROM outbox WHERE name = 'creditor-request-contact'")).toEqual([
      { payload: { request, case: id, contact: contact!.id } },
    ]);
    expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'CREDITOR_REQUEST'", [id])).toEqual([
      { detail: 'Pièce manquante · par e-mail au contact principal du créancier' },
    ]);
    expect((await detail('officerB', id)).creditorRequests).toEqual([expect.objectContaining({ id: request, channel: 'EMAIL', state: 'OPEN' })]);
    const before = worker.simulated.length;
    await worker.run();
    const sent = worker.simulated.slice(before);
    expect(sent.map((message) => [message.to, message.subject])).toEqual([['bruno@exemple.test', 'Une demande du cabinet sur votre dossier LGR-2026-09002']]);
    const html = sent[0]!.html;
    for (const said of ['Bonjour Bruno Contact,', 'Pièce manquante', 'bon de livraison', 'LGR-2026-09002', 'CLI-777']) expect(html).toContain(said);
    expect(html).not.toContain('Débiteur QUATRE');
    expect(html).not.toContain(test.config.PARTNER_PORTAL_URL);
    expect(html).not.toMatch(/\{\{|undefined|\[object/u);
    // Cancelled before it leaves: nothing is sent.
    expect((await ask('officerB', { accounts: 0, contact: contact!.id, topic: 'OTHER' }, id)).status).toBe(204);
    expect((await cancel('officerB', await latest(id), true, id)).status).toBe(204);
    const still = worker.simulated.length;
    await worker.run();
    expect(worker.simulated.length).toBe(still);
    await rows('UPDATE creditors SET portal_enabled = true WHERE id = $1', [test.s.creditorB]);
  });
});
