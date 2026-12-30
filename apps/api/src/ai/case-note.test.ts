import { creditorRequestSuggestion } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { Vault } from '../modules/vault/vault';
import { CASE_NOTE_SYSTEM } from './prompts/case-note';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const NOTE = 'Le débiteur demande un paiement en trois fois. Le cabinet attend sa proposition écrite.';

let test: TestApp;
let worker: MailWorker;
let caseId = '';
const asked: CompletionRequest[] = [];
let writing = () => JSON.stringify({ text: NOTE });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/cases/${caseId}${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const ask = (as = 'officerA') => call(as, 'POST', '/notes/ai-draft');
const summaryOf = async (id: string) => creditorRequestSuggestion.parse((await call('officerA', 'GET', `/notes/ai-draft/${id}`)).body);
const written = async () => {
  const sent = await ask();
  expect(sent.status, JSON.stringify(sent.body)).toBe(200);
  await worker.run();
  return (sent.body as { id: string }).id;
};
const decisionOf = async (id: string) => (await rows<{ decision: string }>('SELECT decision FROM ai_suggestions WHERE ask_id = $1', [id]))[0]?.decision;
const message = (side: 'DEBTOR' | 'STAFF', text: string, days: number) =>
  rows(
    `INSERT INTO portal_messages (case_id, creditor_id, side, text, created_at, author_id)
     VALUES ($1, $2, $3::message_side, $4, now() - make_interval(days => $5), CASE WHEN $3 = 'STAFF' THEN $6::uuid END)`,
    [caseId, test.s.creditorA, side, text, days, test.s.officerA],
  );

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
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-79301', $1, $2, $3) RETURNING id",
    [test.s.creditorA, debtor!.id, test.s.officerA],
  )) as [{ id: string }];
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the summary of the conversation proposed for a note (29/12/2026)', () => {
  it('is off until the firm chooses it, needs a conversation, and is asked by whoever acts on the case', async () => {
    expect((await ask()).body).toEqual({ code: 'AI_OFF' });
    expect((await call('officerA', 'GET', '')).body).toMatchObject({ noteAi: false });
    await rows("INSERT INTO settings (key, value, updated_by) VALUES ('firm.ia.ia13', 'true'::jsonb, $1)", [test.s.director]);
    expect((await call('officerA', 'GET', '')).body).toMatchObject({ noteAi: true });
    expect((await ask()).body).toEqual({ code: 'NO_CONVERSATION' });
    expect((await ask('officerB')).status).toBe(404);
    expect((await ask('director')).status).toBe(403);
  });

  it('reads the last messages, masked, the oldest first, never the comments of the team', async () => {
    await message('DEBTOR', 'Bonjour, ici Fromagerie Discrète : je peux payer en trois fois ? Mon numéro : 06 12 34 56 78.', 3);
    await message('STAFF', 'Bonjour, envoyez-nous votre proposition par écrit.', 2);
    expect((await call('officerA', 'POST', '/comments', { invoiceId: null, text: 'Commentaire interne à taire.' })).status).toBeLessThan(300);
    const id = await written();
    const request = asked.at(-1)!;
    expect(request.model).toBe('modele-rapide');
    expect(request.system).toBe(CASE_NOTE_SYSTEM);
    for (const secret of ['Fromagerie', '06 12', 'interne à taire']) expect(request.user).not.toContain(secret);
    expect(request.user.indexOf('trois fois')).toBeGreaterThan(0);
    expect(request.user.indexOf('trois fois')).toBeLessThan(request.user.indexOf('votre proposition'));
    expect(await summaryOf(id)).toEqual({ waiting: false, last: { outcome: 'SUGGESTED', text: NOTE } });
    expect(await rows('SELECT 1 FROM case_note_asks')).toEqual([]);
    const [line] = await rows<{ input_summary: string }>('SELECT input_summary FROM ai_suggestions WHERE ask_id = $1', [id]);
    expect(line!.input_summary).toMatch(/^2 échanges, \d+ caractères envoyés$/u);
    expect((await call('officerB', 'GET', `/notes/ai-draft/${id}`)).status).toBe(404);
  });

  it('never proposes a threat, a name nor a blank to fill', async () => {
    for (const text of ['Le cabinet menace d’une saisie.', 'Fromagerie Discrète paiera.', 'Le débiteur paiera le [date].']) {
      writing = () => JSON.stringify({ text });
      expect((await summaryOf(await written())).last?.text, text).toBeNull();
    }
    writing = () => JSON.stringify({ text: NOTE });
  });

  it('adds nothing to the history by itself, and says in its journal what became of it', async () => {
    const notes = () => rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'CASE_NOTE'", [caseId]);
    for (const [text, applied, decision] of [
      [NOTE, true, 'ACCEPTED'],
      [`${NOTE} Rappeler lundi.`, true, 'MODIFIED'],
      ['Rappeler lundi.', false, 'IGNORED'],
    ] as const) {
      const before = (await notes()).length;
      const id = await written();
      expect(await notes()).toHaveLength(before);
      expect(await decisionOf(id)).toBe('PENDING');
      expect((await call('officerA', 'POST', '/notes', { text, draft: { id, applied } })).status).toBe(204);
      expect(await decisionOf(id)).toBe(decision);
    }
  });
});
