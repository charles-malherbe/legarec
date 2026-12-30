import { smsIdentifier, measureSms, shellData, smsData, smsTemplates } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { databaseCode } from '../../platform/database/codes';
import { createLogger } from '../../platform/logging/logger';
import { Vault } from '../vault/vault';
import { nationalOf } from './sms-api';
import { replyToken, reportOf } from './sms-partner';
import { accessCodeText, isStop, readSms, readSmsReports } from './sms.jobs';

let test: TestApp;
let worker: MailWorker;
const PHONE_A = '0699000101';
const PHONE_B = '0699000202';
const UNKNOWN = '0699000303';
const STOPPING = '0699000404';
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/sms${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const list = async (as = 'officerA') => smsData.parse((await call(as, 'GET', '')).body);
const read = () => readSms(worker.asWorker, { vault: new Vault(test.config), logger: createLogger('silent') });
/** The key of the SMS Partner account of the tests: the address of the answers is drawn from it. */
const API_KEY = 'cle-de-test-sms-partner';
let replies = 0;
/** Someone answers the short number: SMS Partner posts it to the address given with the sending. */
const arrive = async (sender: string, text: string, type: 'response' | 'stop' = isStop(text) ? 'stop' : 'response') => {
  const answer = await test.call('POST', `/hooks/smspartner/${replyToken(API_KEY)}`, {
    file: Buffer.from(JSON.stringify({ type, phone_number: sender, text, message_id: 1000 + (replies += 1) })),
    headers: { 'content-type': 'application/json' },
  });
  expect(answer.status).toBe(204);
};
const reports = () =>
  readSmsReports(worker.asWorker, {
    vault: new Vault(test.config),
    real: () => false,
    api: () => 'https://api.legarec.fr',
    simulated: worker.smsApi,
    client: () => Promise.reject(new Error('never')),
    logger: createLogger('silent'),
  });
const threadOf = async (phone: string) => (await rows<{ id: string }>("SELECT id FROM conversations WHERE kind = 'SMS' AND counterpart = $1", [phone]))[0]?.id;

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  const contact = (caseId: string, creditorId: string, value: string) =>
    rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, 'VERIFIED', 'IMPORT')",
      [caseId, creditorId, value],
    );
  await contact(test.s.cases.ofA, test.s.creditorA, PHONE_A);
  await contact(test.s.cases.ofB, test.s.creditorB, PHONE_B);
  await contact(test.s.cases.ofA, test.s.creditorA, STOPPING);
  const keyId = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'SMSPARTNER_API_KEY', $2)", [keyId, new Vault(test.config).seal(keyId, API_KEY)]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the numbers', () => {
  it('reads the French and international forms, and STOP', () => {
    expect(nationalOf('+33 6 99 00 01 01')).toBe(PHONE_A);
    expect(nationalOf('0033699000101')).toBe(PHONE_A);
    expect(nationalOf('+32470123456')).toBe('+32470123456');
    expect(nationalOf('hello')).toBeNull();
    expect(isStop('Stop.')).toBe(true);
    expect(isStop('STOP SMS')).toBe(true);
    expect(isStop('Je ne peux pas stopper')).toBe(false);
  });
});

describe('the SMS received', () => {
  it('go to the case whose phone it is, once, seen by those who read it', async () => {
    await arrive('+33699000101', 'Bonjour, je paie vendredi.');
    await arrive('+33699000202', 'Bien reçu.');
    expect(await read()).toBe(2);
    expect(await read()).toBe(0);
    const mine = await list('officerA');
    const thread = mine.threads.find((item) => item.caseId === test.s.cases.ofA)!;
    expect(thread).toMatchObject({ linked: true, stopped: false, phone: '06 99 •• •• 01', unread: 1, canAct: true, next: 'Selon le scénario' });
    expect(thread.messages.map((item) => [item.direction, item.text])).toEqual([['IN', 'Bonjour, je paie vendredi.']]);
    // Never the case of another officer.
    expect(mine.threads.some((item) => item.caseId === test.s.cases.ofB)).toBe(false);
    expect(mine.stats).toBeNull();
    expect((await list('manager')).stats).not.toBeNull();
    // The Developer reads them as the Director (19/12/2026).
    expect((await call('developerAlone', 'GET', '')).status).toBe(200);
  });

  it('count in the menu as the page shows them unread, until they are read (25/12/2026)', async () => {
    const counted = async (as: string) => shellData.parse((await test.call('GET', '/staff/shell', { as })).body).counts.unreadSms;
    const shown = async (as: string) => (await list(as)).threads.reduce((sum, item) => sum + item.unread, 0);
    const before = { officerA: await counted('officerA'), officerB: await counted('officerB') };
    await arrive('+33699000101', 'Et pour le solde ?');
    await read();
    expect(await counted('officerA')).toBe(before.officerA + 1);
    expect(await counted('officerB')).toBe(before.officerB);
    for (const as of ['officerA', 'manager']) expect(await counted(as)).toBe(await shown(as));
    const thread = (await list('officerA')).threads.find((item) => item.caseId === test.s.cases.ofA)!;
    expect((await call('officerA', 'POST', `/${thread.id}/read`)).status).toBe(204);
    expect(await counted('officerA')).toBe(await shown('officerA'));
    expect(await counted('officerA')).toBe(before.officerA + 1 - thread.unread);
  });

  it('never keep the access code of the debtor who wrote', async () => {
    const shown = await test.call('GET', `/staff/cases/${test.s.cases.ofB}/access-code`, { as: 'officerB' });
    const { code } = shown.body as { code: string };
    expect(code).toMatch(/^[A-Z]{4}$/u);
    await arrive('+33699000202', `Je n'arrive pas a entrer ${code.toLowerCase()} sur le site`);
    expect(await read()).toBe(1);
    const [stored] = await rows<{ text: string }>("SELECT text FROM exchanges WHERE channel = 'SMS' AND direction = 'IN' ORDER BY occurred_at DESC LIMIT 1");
    expect(stored!.text).toBe("Je n'arrive pas a entrer •••• sur le site");
  });
  it('are read by whoever acts on the case', async () => {
    const id = (await threadOf(PHONE_A))!;
    expect((await call('officerB', 'POST', `/${id}/read`)).status).toBe(404);
    expect((await call('director', 'POST', `/${id}/read`)).status).toBe(403);
    expect((await call('officerA', 'POST', `/${id}/read`)).status).toBe(204);
    expect((await list('officerA')).threads.find((item) => item.id === id)?.unread).toBe(0);
    expect((await call('officerA', 'POST', `/${randomUUID()}/read`)).status).toBe(404);
  });
});

describe('an answer by SMS', () => {
  it('leaves by the worker, in the international form, and goes into the history of the case', async () => {
    const id = (await threadOf(PHONE_A))!;
    expect((await call('officerB', 'POST', `/${id}/messages`, { text: 'Merci.' })).status).toBe(404);
    expect((await call('director', 'POST', `/${id}/messages`, { text: 'Merci.' })).status).toBe(403);
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Merci, nous notons votre paiement.' })).status).toBe(204);
    await worker.run();
    expect(worker.smsApi.sent.at(-1)).toMatchObject({ to: '+33699000101', text: 'Merci, nous notons votre paiement.' });
    const [sent] = await rows<{ state: string; message_id: string }>(
      "SELECT state, message_id FROM exchanges WHERE conversation_id = $1 AND direction = 'OUT'",
      [id],
    );
    expect(sent?.state).toBe('SENT');
    expect(sent?.message_id).toMatch(/^smspartner-out:/u);
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'SMS_SENT'", [test.s.cases.ofA])).toHaveLength(1);
    const last = (await list('officerA')).threads.find((item) => item.id === id)!.messages.at(-1)!;
    expect(last).toMatchObject({ direction: 'OUT', failed: false });
    expect(last.meta).toContain('envoyé');
  });

  it('starts from a template filled with the case, for whoever acts on it (30/12/2026)', async () => {
    const id = (await threadOf(PHONE_A))!;
    expect((await call('officerB', 'GET', `/${id}/templates`)).status).toBe(404);
    expect((await call('director', 'GET', `/${id}/templates`)).status).toBe(403);
    const texts = async () => smsTemplates.parse((await call('officerA', 'GET', `/${id}/templates`)).body).items;
    // Nothing to claim: every template asks for something, none is offered.
    expect(await texts()).toEqual([]);
    await rows(
      `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents)
       SELECT id, creditor_id, 'F-2026-0712', '2026-08-15', '2026-09-14', 1860000, 1860000 FROM cases WHERE id = $1`,
      [test.s.cases.ofA],
    );
    const items = await texts();
    expect(items.map((item) => item.id)).toEqual([
      'sms-premier',
      'sms-rappel',
      'sms-silence',
      'sms-promesse',
      'sms-echeance',
      'sms-echeance-manquee',
      'sms-appel',
    ]);
    const [debtor] = await rows<{ siren: string | null; reference: string }>(
      'SELECT d.siren, c.reference FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = $1',
      [test.s.cases.ofA],
    );
    const portal = test.config.DEBTOR_PORTAL_URL.replace(/^https?:\/\//u, '').replace(/\/$/u, '');
    for (const item of items) {
      expect(item.text).toContain(smsIdentifier(debtor!.siren, debtor!.reference));
      expect(item.text).not.toMatch(/\{\{|STOP/u);
    }
    expect(items[1]!.text).toContain(portal);
    // Hidden in Paramètres › Modèles: no longer offered.
    await rows("INSERT INTO hidden_templates (code, hidden_by) SELECT 'sms-rappel', id FROM users LIMIT 1");
    expect((await texts()).map((item) => item.id)).not.toContain('sms-rappel');
    await rows("DELETE FROM hidden_templates WHERE code = 'sms-rappel'");
    await rows("DELETE FROM case_invoices WHERE case_id = $1 AND number = 'F-2026-0712'", [test.s.cases.ofA]);
  });

  it('gives the address of the payment portal to add, and never takes a value between brackets', async () => {
    const id = (await threadOf(PHONE_A))!;
    expect((await list('officerA')).portalLink).toBe(test.config.DEBTOR_PORTAL_URL.replace(/^https?:\/\//u, '').replace(/\/$/u, ''));
    const before = worker.smsApi.sent.length;
    for (const text of ['Votre espace : [LIEN ESPACE DEBITEUR]. STOP : répondez STOP', 'Merci, nous notons votre règlement prévu le [DATE].'])
      expect((await call('officerA', 'POST', `/${id}/messages`, { text })).status).toBe(422);
    await worker.run();
    expect(worker.smsApi.sent).toHaveLength(before);
  });

  it('reads what SMS Partner says of each SMS sent: delivered, not delivered, or still on its way', async () => {
    const now = new Date('2026-12-04T10:00:00Z');
    expect(reportOf('Delivered', 1764842280, now)).toEqual({ state: 'DELIVERED', at: new Date(1764842280 * 1000) });
    expect(reportOf('Delivered', '2026-12-04 09:58:00', now)).toEqual({ state: 'DELIVERED', at: new Date('2026-12-04T09:58:00') });
    expect(reportOf('Not delivered', 1764842280, now)).toEqual({ state: 'FAILED' });
    expect(reportOf('ko', undefined, now)).toEqual({ state: 'FAILED' });
    expect(reportOf('Waiting', undefined, now)).toEqual({ state: 'PENDING' });
    expect(reportOf('Numéro introuvable', undefined, now)).toEqual({ state: 'PENDING' });
    expect(reportOf(undefined, undefined, now)).toEqual({ state: 'PENDING' });
    // A date to come, or none that can be read: the moment of the reading.
    expect(reportOf('Delivered', 1798761600, now)).toEqual({ state: 'DELIVERED', at: now });
    expect(reportOf('Delivered', 'jamais', now)).toEqual({ state: 'DELIVERED', at: now });

    const id = (await threadOf(PHONE_A))!;
    for (const text of ['Premier envoi suivi.', 'Deuxième envoi suivi.', 'Troisième envoi suivi.'])
      expect((await call('officerA', 'POST', `/${id}/messages`, { text })).status).toBe(204);
    await worker.run();
    const [first, second, third] = worker.smsApi.sent.slice(-3);
    worker.smsApi.states.set(first!.id, { state: 'DELIVERED', at: new Date(Date.now() - 60_000) });
    worker.smsApi.states.set(second!.id, { state: 'FAILED' });
    expect(third).toBeDefined();
    expect(await reports()).toBe(2);
    // Read once: nothing more is said of them.
    expect(await reports()).toBe(0);
    const states = await rows<{ text: string; state: string; error_code: string | null; delivered: boolean }>(
      "SELECT text, state, error_code, delivered_at IS NOT NULL AS delivered FROM exchanges WHERE conversation_id = $1 AND text LIKE '%envoi suivi.' ORDER BY occurred_at, id",
      [id],
    );
    expect(states).toEqual([
      { text: 'Premier envoi suivi.', state: 'SENT', error_code: null, delivered: true },
      { text: 'Deuxième envoi suivi.', state: 'FAILED', error_code: 'UNDELIVERED', delivered: false },
      { text: 'Troisième envoi suivi.', state: 'SENT', error_code: null, delivered: false },
    ]);
    const shown = (await list('officerA')).threads.find((item) => item.id === id)!.messages;
    const meta = (text: string) => shown.find((item) => item.text === text)!;
    expect(meta('Premier envoi suivi.').meta).toContain('distribué');
    expect(meta('Premier envoi suivi.').failed).toBe(false);
    expect(meta('Deuxième envoi suivi.')).toMatchObject({ failed: true });
    expect(meta('Deuxième envoi suivi.').meta).toContain('non distribué');
    expect(meta('Troisième envoi suivi.').meta).toContain('envoyé');
    // The rate counts the SMS whose fate is known.
    expect((await list('manager')).stats?.delivered).toBeGreaterThan(0);
  });

  it('refused by SMS Partner says so on the message', async () => {
    const id = (await threadOf(PHONE_A))!;
    worker.smsApi.refuseNext = 'SMS_REFUSED';
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Second message.' })).status).toBe(204);
    await worker.run();
    const last = (await list('officerA')).threads.find((item) => item.id === id)!.messages.at(-1)!;
    expect(last).toMatchObject({ text: 'Second message.', failed: true });
    expect(last.meta).toContain('non distribué');
  });

  it('never leaves for a number that answered STOP', async () => {
    await arrive('+33699000404', 'STOP');
    expect(await read()).toBe(1);
    const id = (await threadOf(STOPPING))!;
    const thread = (await list('officerA')).threads.find((item) => item.id === id)!;
    expect(thread).toMatchObject({ stopped: true, next: 'Aucun : réponse STOP' });
    const before = worker.smsApi.sent.length;
    const refused = await call('officerA', 'POST', `/${id}/messages`, { text: 'Bonjour.' });
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'STOPPED' });
    await worker.run();
    expect(worker.smsApi.sent).toHaveLength(before);
  });

  it('is lifted by the manager once the debtor asked again, never by the officer, and a new STOP stops it again', async () => {
    const id = (await threadOf(STOPPING))!;
    expect((await list('officerA')).threads.find((item) => item.id === id)).toMatchObject({ stopped: true, canLift: false });
    expect((await list('manager')).threads.find((item) => item.id === id)).toMatchObject({ stopped: true, canLift: true });
    // The colleague confirms that the debtor asked: nothing else is accepted.
    expect((await call('manager', 'POST', `/${id}/stop-lift`, {})).status).toBe(422);
    expect((await call('manager', 'POST', `/${id}/stop-lift`, { debtorAsked: false })).status).toBe(422);
    // The officer, and the Director on a case not theirs, cannot; another officer does not see it.
    expect((await call('officerA', 'POST', `/${id}/stop-lift`, { debtorAsked: true })).status).toBe(403);
    expect((await call('director', 'POST', `/${id}/stop-lift`, { debtorAsked: true })).status).toBe(403);
    expect((await call('officerB', 'POST', `/${id}/stop-lift`, { debtorAsked: true })).status).toBe(404);
    expect((await call('manager', 'POST', `/${id}/stop-lift`, { debtorAsked: true })).status).toBe(204);
    expect(await call('manager', 'POST', `/${id}/stop-lift`, { debtorAsked: true })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    const [lifted] = await rows<{ lifted_by: string; lifted: boolean }>(
      'SELECT lifted_by, lifted_at IS NOT NULL AS lifted FROM phone_opt_outs WHERE phone = $1',
      [STOPPING],
    );
    expect(lifted).toEqual({ lifted_by: test.s.manager, lifted: true });
    expect(await rows("SELECT entity_type, params FROM audit_log WHERE action = 'SMS_STOP_LIFTED' AND entity_id = $1", [id])).toEqual([
      { entity_type: 'conversation', params: {} },
    ]);
    expect(await rows("SELECT title FROM case_events WHERE case_id = $1 AND kind = 'SMS_STOP_LIFTED'", [test.s.cases.ofA])).toEqual([
      { title: 'STOP levé : SMS rétablis à la demande du débiteur' },
    ]);
    expect((await list('officerA')).threads.find((item) => item.id === id)).toMatchObject({ stopped: false, canLift: false, next: 'Selon le scénario' });
    // The officer writes again: the SMS leaves.
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Bonjour, merci de votre retour.' })).status).toBe(204);
    // A new STOP stops the number again, and clears the lifting.
    await arrive('+33699000404', 'Stop');
    expect(await read()).toBe(1);
    expect(await rows('SELECT lifted_by, lifted_at FROM phone_opt_outs WHERE phone = $1', [STOPPING])).toEqual([{ lifted_by: null, lifted_at: null }]);
    expect((await list('manager')).threads.find((item) => item.id === id)).toMatchObject({ stopped: true, canLift: true });
  });
});

describe('a STOP lifted by the Developer for the Director (question 410)', () => {
  /** A case of `officer` whose mobile answered STOP. */
  const stopped = async (officer: string, phone: string) => {
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Désinscrit SAS') RETURNING id");
    const [made] = await rows<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ($1, $2, $3, $4) RETURNING id', [
      `LGR-2026-9${phone.slice(-4)}`,
      test.s.creditorA,
      debtor!.id,
      officer,
    ]);
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, 'VERIFIED', 'IMPORT')",
      [made!.id, test.s.creditorA, phone],
    );
    await arrive(`+33${phone.slice(1)}`, 'STOP');
    expect(await read()).toBe(1);
    return { caseId: made!.id, id: (await threadOf(phone))!, phone };
  };
  const asDeveloper = (id: string) =>
    test.pool
      .run(
        { kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: [] },
        (tx) => tx.$queryRaw`SELECT app.lift_sms_stop(${id}::uuid) AS lifted`,
      )
      .catch((error: unknown) => databaseCode(error) ?? String(error));
  const lift = (as: string, id: string) => call(as, 'POST', `/${id}/stop-lift`, { debtorAsked: true });

  it('on a case of an officer and of the manager, in his own name (19/12/2026)', async () => {
    for (const [officer, reader, phone] of [
      [test.s.officerA, 'officerA', '0699001111'],
      [test.s.manager, 'manager', '0699001212'],
    ] as const) {
      const { caseId, id } = await stopped(officer, phone);
      expect((await list('developer')).threads.find((item) => item.id === id)).toMatchObject({ stopped: true, canAct: true, canLift: true });
      expect((await lift('developer', id)).status).toBe(204);
      expect(await rows('SELECT lifted_by, lifted_at IS NOT NULL AS lifted FROM phone_opt_outs WHERE phone = $1', [phone])).toEqual([
        { lifted_by: test.s.developer, lifted: true },
      ]);
      expect(await rows("SELECT actor_id, on_behalf_of_id FROM audit_log WHERE action = 'SMS_STOP_LIFTED' AND entity_id = $1", [id])).toEqual([
        { actor_id: test.s.developer, on_behalf_of_id: null },
      ]);
      expect(await rows("SELECT actor_id, on_behalf_of_id FROM case_events WHERE case_id = $1 AND kind = 'SMS_STOP_LIFTED'", [caseId])).toEqual([
        { actor_id: test.s.developer, on_behalf_of_id: null },
      ]);
      const { history } = (await test.call('GET', `/staff/cases/${caseId}`, { as: reader })).body as {
        history: { title: string; actor: string; onBehalfOf: string | null }[];
      };
      expect(history.map((entry) => [entry.title, entry.actor, entry.onBehalfOf])).toContainEqual([
        'STOP levé : SMS rétablis à la demande du débiteur',
        'Devon Test',
        null,
      ]);
    }
  });

  it('on a case of a Director too (19/12/2026, « sans limite »), never for a number of no case', async () => {
    const mine = await stopped(test.s.officerA, '0699001313');
    // A case of a Director: his to lift as well, by the API and by PostgreSQL.
    const theirs = await stopped(test.s.director, '0699001414');
    const also = await stopped(test.s.director, '0699001616');
    expect((await list('developer')).threads.find((item) => item.id === theirs.id)).toMatchObject({ canLift: true });
    expect((await lift('developer', theirs.id)).status).toBe(204);
    expect(await asDeveloper(also.id)).not.toBe('42501');
    // A number of no case stays the manager's (question 410 leaves it out).
    await arrive('+33699001515', 'STOP');
    expect(await read()).toBe(1);
    const lone = (await threadOf('0699001515'))!;
    expect((await lift('developer', lone)).status).toBe(404);
    expect(await asDeveloper(lone)).toBe('42501');
    expect(
      await rows('SELECT phone, lifted_at IS NOT NULL AS lifted FROM phone_opt_outs WHERE phone = ANY($1::text[]) ORDER BY phone', [
        [mine.phone, theirs.phone, '0699001515', also.phone],
      ]),
    ).toEqual([
      { phone: mine.phone, lifted: false },
      { phone: theirs.phone, lifted: true },
      { phone: '0699001515', lifted: false },
      { phone: also.phone, lifted: true },
    ]);
  });
});

describe('an unknown number', () => {
  it('is seen by the manager alone, who links it to a case', async () => {
    await arrive('+33699000303', 'Qui êtes-vous ?');
    expect(await read()).toBe(1);
    const id = (await threadOf(UNKNOWN))!;
    expect((await list('officerA')).threads.some((item) => item.id === id)).toBe(false);
    expect((await list('director')).threads.some((item) => item.id === id)).toBe(false);
    const seen = (await list('manager')).threads.find((item) => item.id === id)!;
    expect(seen).toMatchObject({ linked: false, name: 'Numéro inconnu', creditor: 'À rattacher', due: null, status: null, next: '—', canAct: true });
    expect((await call('officerA', 'POST', `/${id}/link`, { caseId: test.s.cases.ofA })).status).toBe(404);
    expect((await call('manager', 'POST', `/${id}/link`, { caseId: randomUUID() })).status).toBe(404);
    expect((await call('manager', 'POST', `/${id}/link`, { caseId: test.s.cases.ofA })).status).toBe(204);
    expect((await call('manager', 'POST', `/${id}/link`, { caseId: test.s.cases.ofA })).status).toBe(409);
    const linked = (await list('officerA')).threads.find((item) => item.id === id)!;
    expect(linked).toMatchObject({ linked: true, caseId: test.s.cases.ofA });
    expect(linked.messages.map((item) => item.text)).toEqual(['Qui êtes-vous ?']);
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'SMS_LINKED'", [test.s.cases.ofA])).toHaveLength(1);
  });

  it('is read again without the access code of the debtor of the case it is linked to (07/12/2026)', async () => {
    const { code } = (await test.call('GET', `/staff/cases/${test.s.cases.ofA}/access-code`, { as: 'officerA' })).body as { code: string };
    // Nobody knew whose code it was when it arrived: only the net after the word « code » held.
    await arrive('+33699000606', `Bonjour, j'ai tapé ${code} puis code ${code} sans succès`);
    expect(await read()).toBe(1);
    const id = (await threadOf('0699000606'))!;
    const texts = () => rows<{ text: string }>("SELECT text FROM exchanges WHERE conversation_id = $1 AND direction = 'IN'", [id]);
    expect(await texts()).toEqual([{ text: `Bonjour, j'ai tapé ${code} puis code •••• sans succès` }]);
    expect((await call('manager', 'POST', `/${id}/link`, { caseId: test.s.cases.ofA })).status).toBe(204);
    expect(await rows("SELECT name FROM outbox WHERE name = 'linked-sms-codes' AND payload->>'conversation' = $1", [id])).toEqual([
      { name: 'linked-sms-codes' },
    ]);
    await worker.run();
    expect(await texts()).toEqual([{ text: "Bonjour, j'ai tapé •••• puis code •••• sans succès" }]);
  });
});

describe('the access code asked again', () => {
  let number = 30_000;
  const siren = (): string => {
    for (;;) {
      number += 1;
      const digits = String(730_000_000 + number);
      const sum = [...digits].reverse().reduce((total, char, index) => {
        const value = Number(char) * (index % 2 === 1 ? 2 : 1);
        return total + (value > 9 ? value - 9 : value);
      }, 0);
      if (sum % 10 === 0) return digits;
    }
  };
  /** A company with an announced case of officer A, its code drawn as a colleague shows it, and a mobile. */
  const debtor = async (mobile: string, status = 'VERIFIED') => {
    const value = siren();
    const [made] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1, $2, $3) RETURNING id', [
      'COMPANY',
      `Débiteur ${value}`,
      value,
    ]);
    const [held] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, first_letter_reference, first_letter_on) VALUES ($1, $2, $3, $4, 'LR-2026-0001', '2026-11-02') RETURNING id",
      [`LGR-2026-${String(number).padStart(5, '0')}`, test.s.creditorA, made!.id, test.s.officerA],
    );
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, $4, 'CALL')",
      [held!.id, test.s.creditorA, mobile, status],
    );
    const { code } = (await test.call('GET', `/staff/cases/${held!.id}/access-code`, { as: 'officerA' })).body as { code: string };
    return { value, code };
  };
  const ask = (value: string) =>
    test.call('POST', '/debtor/code-by-sms', { body: { kind: 'SIREN', value }, headers: { 'x-forwarded-for': `10.9.${number % 250}.${(number >> 8) % 250}` } });

  it('is one SMS that names no case', () => {
    expect(measureSms(accessCodeText('ABCD')).segments).toBe(1);
  });

  it('leaves for the confirmed mobile of the debtor, once, and is kept nowhere', async () => {
    const { value, code } = await debtor('0699000505');
    expect((await ask(value)).status).toBe(200);
    await worker.run();
    expect(worker.smsApi.sent.at(-1)).toMatchObject({ to: '+33699000505', text: accessCodeText(code) });
    const before = worker.smsApi.sent.length;
    await worker.run();
    expect(worker.smsApi.sent).toHaveLength(before);
    // In no exchange and no history: the code stays in the message alone.
    expect(await rows("SELECT 1 FROM exchanges WHERE counterpart = '0699000505'")).toEqual([]);
    expect(await rows('SELECT 1 FROM exchanges WHERE text LIKE $1', [`%${code}%`])).toEqual([]);
  });

  it('never leaves for a number that answered STOP', async () => {
    const { value } = await debtor('0699000606');
    await rows("INSERT INTO phone_opt_outs (phone, stopped_at) VALUES ('0699000606', now())");
    const before = worker.smsApi.sent.length;
    expect((await ask(value)).status).toBe(200);
    await worker.run();
    expect(worker.smsApi.sent).toHaveLength(before);
  });
});

describe('the cap of contacts', () => {
  it('stops a second SMS in the week, unless the manager gives a reason; an answer of less than 7 days always goes', async () => {
    const phone = '0699000808';
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, 'VERIFIED', 'CALL')",
      [test.s.cases.ofA, test.s.creditorA, phone],
    );
    const [thread] = await rows<{ id: string }>(
      "INSERT INTO conversations (kind, case_id, creditor_id, counterpart, counterpart_name, last_message_at) VALUES ('SMS', $1, $2, $3, '', now() - interval '10 days') RETURNING id",
      [test.s.cases.ofA, test.s.creditorA, phone],
    );
    const id = thread!.id;
    await rows(
      "INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, counterpart, text, message_id, occurred_at) VALUES ($1, $2, $3, 'SMS', 'IN', 'RECEIVED', $4, 'Ancien message.', 'ovh-sms-in:cap-1', now() - interval '10 days')",
      [id, test.s.cases.ofA, test.s.creditorA, phone],
    );
    // One a week by default, all creditors together: the replies of the other tests are answers, and do not count.
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Message de la semaine.' })).status).toBe(204);
    const capped = await call('officerA', 'POST', `/${id}/messages`, { text: 'Message au-delà du plafond.' });
    expect(capped).toMatchObject({ status: 409, body: { code: 'CONTACT_CAP' } });
    expect(await rows("SELECT 1 FROM exchanges WHERE text = 'Message au-delà du plafond.'")).toEqual([]);
    const reason = 'Le débiteur a demandé ce rappel par téléphone.';
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Message au-delà du plafond.', capOverride: reason })).status).toBe(403);
    expect((await call('manager', 'POST', `/${id}/messages`, { text: 'Message au-delà du plafond.', capOverride: reason })).status).toBe(204);
    expect(await rows("SELECT cap_override_reason FROM exchanges WHERE text = 'Message au-delà du plafond.'")).toEqual([{ cap_override_reason: reason }]);
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'CAP_OVERRIDDEN'", [test.s.cases.ofA])).toHaveLength(1);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'CONTACT_CAP_OVERRIDDEN' AND entity_type = 'exchange'")).toEqual([{ params: {} }]);
    // The debtor answers: the answer of the officer goes, beyond the cap.
    await rows(
      "INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, counterpart, text, message_id) VALUES ($1, $2, $3, 'SMS', 'IN', 'RECEIVED', $4, 'Je rappelle demain.', 'ovh-sms-in:cap-2')",
      [id, test.s.cases.ofA, test.s.creditorA, phone],
    );
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Merci.' })).status).toBe(204);
  });
});

describe('the figures of the firm', () => {
  it('give the share of the conversations written to that answered after, over 30 days', async () => {
    const phone = '0699000909';
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, 'VERIFIED', 'IMPORT')",
      [test.s.cases.ofA, test.s.creditorA, phone],
    );
    const rate = async () => (await list('manager')).stats!.answerRate;
    const before = await rate();
    // A debtor who writes first: nobody wrote to them, the rate does not move.
    await arrive('+33699000909', 'Bonjour, qui êtes-vous ?');
    expect(await read()).toBe(1);
    expect(await rate()).toBe(before);
    // The officer answers: written to, not answered yet.
    const id = (await threadOf(phone))!;
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Le cabinet Legarec, au sujet de votre dossier.' })).status).toBe(204);
    await worker.run();
    const written = await rate();
    expect(written).toBeLessThanOrEqual(before);
    // The debtor answers after it: the conversation counts as answered.
    await arrive('+33699000909', 'Merci, je vous rappelle.');
    expect(await read()).toBe(1);
    const answered = await rate();
    expect(answered).toBeGreaterThan(written);
    expect(answered).toBeLessThanOrEqual(100);
  });
});

describe('the address SMS Partner posts the answers to', () => {
  const post = (token: string, body: unknown) =>
    test.call('POST', `/hooks/smspartner/${token}`, {
      file: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
      headers: { 'content-type': 'application/json' },
    });
  const inbox = async () => (await rows<{ n: number }>('SELECT count(*)::int AS n FROM sms_inbox'))[0]!.n;

  it('refuses another token, and writes nothing', async () => {
    await read();
    const answer = { type: 'response', phone_number: '+33699000101', text: 'Bonjour', message_id: 5 };
    for (const token of [replyToken('une autre clé'), 'x', 'a'.repeat(200)]) expect((await post(token, answer)).status, token).toBe(401);
    expect(await inbox()).toBe(0);
  });

  it('writes the same answer once, and leaves what it cannot read', async () => {
    const token = replyToken(API_KEY);
    const answer = { type: 'response', phone_number: '+33 6 99 00 01 01', text: 'Je paie demain.', message_id: 77 };
    expect((await post(token, answer)).status).toBe(204);
    expect((await post(token, answer)).status).toBe(204);
    for (const other of ['pas du JSON', { type: 'survey', phone_number: '+33699000101', text: 'x' }, { type: 'response', phone_number: 'inconnu', text: 'x' }])
      expect((await post(token, other)).status).toBe(204);
    expect(await inbox()).toBe(1);
    expect(await read()).toBe(1);
    expect(await inbox()).toBe(0);
    const id = (await threadOf(PHONE_A))!;
    expect((await list('officerA')).threads.find((item) => item.id === id)!.messages.some((item) => item.text === 'Je paie demain.')).toBe(true);
  });

  it('is refused to everyone while the vault holds no key', async () => {
    await rows("UPDATE vault_secrets SET status = 'REVOKED', value_cipher = NULL WHERE name = 'SMSPARTNER_API_KEY'");
    try {
      expect((await post(replyToken(API_KEY), { type: 'stop', phone_number: '+33699000101', text: 'STOP' })).status).toBe(401);
    } finally {
      const keyId = randomUUID();
      await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'SMSPARTNER_API_KEY', $2)", [
        keyId,
        new Vault(test.config).seal(keyId, API_KEY),
      ]);
    }
  });
});
