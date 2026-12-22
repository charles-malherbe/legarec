import { creditorRequestSuggestion } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { Vault } from '../modules/vault/vault';
import { EMAIL_SUBJECT_SYSTEM } from './prompts/email-subject';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const SUBJECT = 'Suite à notre échange';
const TEXT = 'Bonjour,\n\nVoici, comme convenu, la proposition d’échéancier à signer dans votre espace.';
const TO = 'gerant@fromagerie-discrete.example';

let test: TestApp;
let worker: MailWorker;
let caseId = '';
const asked: CompletionRequest[] = [];
let writing = () => JSON.stringify({ text: SUBJECT });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/emails${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const ask = (text = TEXT, as = 'officerA') => call(as, 'POST', '/ai-subject', { caseId, text });
const subjectOf = async (id: string) => creditorRequestSuggestion.parse((await call('officerA', 'GET', `/ai-subject/${id}`)).body);
const written = async (text = TEXT) => {
  const sent = await ask(text);
  expect(sent.status).toBe(200);
  await worker.run();
  return (sent.body as { id: string }).id;
};
const set = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb', [
    key,
    value,
    test.s.director,
  ]);
const line = async (id: string) =>
  (
    await rows<{ feature: string; decision: string; input_summary: string }>('SELECT feature, decision, input_summary FROM ai_suggestions WHERE ask_id = $1', [
      id,
    ])
  )[0]!;

beforeAll(async () => {
  test = await startApp([], { services: ON });
  worker = startMailWorker(test, {
    ai: aiSetup(
      { ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2 } as never,
      new SimulatedProvider((request) => (asked.push(request), writing())),
    )!,
  });
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Fromagerie Discrète') RETURNING id");
  [{ id: caseId }] = (await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-79201', $1, $2, $3) RETURNING id",
    [test.s.creditorA, debtor!.id, test.s.officerA],
  )) as [{ id: string }];
  await rows(
    "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'VERIFIED', 'IMPORT')",
    [caseId, test.s.creditorA, TO],
  );
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  // The message leaves from the author's own mailbox at OVH.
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

describe('the subject of an e-mail proposed by the assistant (22/12/2026)', () => {
  it('is off until the firm chooses it, then asked by whoever acts on the case only', async () => {
    expect((await ask()).body).toEqual({ code: 'AI_OFF' });
    expect((await call('officerA', 'GET', '')).body).toMatchObject({ subjectAi: false });
    await set('firm.ia.ia12', 'true');
    expect((await call('officerA', 'GET', '')).body).toMatchObject({ subjectAi: true });
    expect((await ask(TEXT, 'officerB')).status).toBe(404);
    expect((await ask(TEXT, 'director')).status).toBe(403);
    expect((await ask('Trop court')).status).toBe(422);
  });

  it('sends the masked text alone, then forgets it', async () => {
    const id = await written(`Bonjour Fromagerie Discrète, joignez-moi au 06 12 34 56 78 ou à ${TO}.`);
    const request = asked.at(-1)!;
    expect(request.model).toBe('modele-rapide');
    expect(request.system).toBe(EMAIL_SUBJECT_SYSTEM);
    for (const secret of ['Fromagerie', '06 12', TO]) expect(request.user).not.toContain(secret);
    expect(request.user).toContain('LGR-2026-79201');
    expect(await subjectOf(id)).toEqual({ waiting: false, last: { outcome: 'SUGGESTED', text: SUBJECT } });
    expect(await rows('SELECT 1 FROM email_subject_asks')).toEqual([]);
    expect(await line(id)).toMatchObject({ feature: 'EMAIL_SUBJECT', decision: 'PENDING' });
    expect((await line(id)).input_summary).toMatch(/^Message de \d+ caractères, \d+ caractères envoyés$/u);
    expect((await call('officerB', 'GET', `/ai-subject/${id}`)).status).toBe(404);
  });

  it('never proposes an amount, a word of debt, a name nor a blank to fill', async () => {
    for (const text of ['Votre dette de 1 200 €', 'Facture impayée', 'Mise en demeure', 'Fromagerie Discrète, votre dossier', 'Votre dossier [référence]']) {
      writing = () => JSON.stringify({ text });
      expect((await subjectOf(await written())).last?.text, text).toBeNull();
    }
    writing = () => JSON.stringify({ text: SUBJECT });
  });

  it('says in its journal what became of it once the message is sent', async () => {
    // Three messages in a row: the cap of e-mails a week is of two by default.
    await set('firm.relances.emails', '"3"');
    for (const [subject, applied, decision] of [
      [SUBJECT, true, 'ACCEPTED'],
      [`${SUBJECT} de ce matin`, true, 'MODIFIED'],
      ['Votre dossier', false, 'IGNORED'],
    ] as const) {
      const id = await written();
      const sent = await call('officerA', 'POST', '/messages', { to: TO, subject, paragraphs: ['Bonjour.'], caseId, subjectDraft: { id, applied } });
      expect(sent.status, JSON.stringify(sent.body)).toBe(204);
      expect((await line(id)).decision).toBe(decision);
    }
  });
});
