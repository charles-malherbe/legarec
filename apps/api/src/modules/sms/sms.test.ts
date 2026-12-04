import { smsData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { createLogger } from '../../platform/logging/logger';
import { Vault } from '../vault/vault';
import { nationalOf } from './ovh-sms';
import { isStop, readSms } from './sms.jobs';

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
const read = () =>
  readSms(worker.asWorker, {
    vault: new Vault(test.config),
    real: false,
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
    worker.smsApi.arrive('+33699000101', 'Bonjour, je paie vendredi.');
    worker.smsApi.arrive('+33699000202', 'Bien reçu.');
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
    expect((await call('developer', 'GET', '')).status).toBe(403);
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
    expect(sent?.message_id).toMatch(/^ovh-sms-out:/u);
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'SMS_SENT'", [test.s.cases.ofA])).toHaveLength(1);
    const last = (await list('officerA')).threads.find((item) => item.id === id)!.messages.at(-1)!;
    expect(last).toMatchObject({ direction: 'OUT', failed: false });
    expect(last.meta).toContain('envoyé');
  });

  it('refused by OVH says so on the message', async () => {
    const id = (await threadOf(PHONE_A))!;
    worker.smsApi.refuseNext = true;
    expect((await call('officerA', 'POST', `/${id}/messages`, { text: 'Second message.' })).status).toBe(204);
    await worker.run();
    const last = (await list('officerA')).threads.find((item) => item.id === id)!.messages.at(-1)!;
    expect(last).toMatchObject({ text: 'Second message.', failed: true });
    expect(last.meta).toContain('non distribué');
  });

  it('never leaves for a number that answered STOP', async () => {
    worker.smsApi.arrive('+33699000404', 'STOP');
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
});

describe('an unknown number', () => {
  it('is seen by the manager alone, who links it to a case', async () => {
    worker.smsApi.arrive('+33699000303', 'Qui êtes-vous ?');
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
});
