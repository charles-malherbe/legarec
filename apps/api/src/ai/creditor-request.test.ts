import { caseDetail, creditorRequestSuggestion } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { Vault } from '../modules/vault/vault';
import { CREDITOR_REQUEST_SYSTEM } from './prompts/creditor-request';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const DRAFT = 'Bonjour,\n\nPourriez-vous nous transmettre le bon de livraison signé de la facture F-2026-0931 ?\n\nMerci d’avance.';

let test: TestApp;
let worker: MailWorker;
let caseId = '';
let creditorId = '';
let code = '';
const asked: CompletionRequest[] = [];
let drafting = () => JSON.stringify({ text: DRAFT });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const send = (as: string, method: string, path: string, body?: unknown, id = caseId) =>
  test.call(method, `/staff/cases/${id}/creditor-requests${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const ask = (note = '', topic = 'MISSING_ATTACHMENT', as = 'officerA') => send(as, 'POST', '/ai-draft', { topic, note });
const draftOf = async (id: string) => creditorRequestSuggestion.parse((await send('officerA', 'GET', `/ai-draft/${id}`)).body);
/** Asked, then written by the worker. */
const drafted = async (note = '') => {
  const sent = await ask(note);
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
    await rows<{ feature: string; outcome: string; decision: string; model: string; asked_by: string; input_summary: string }>(
      'SELECT feature, outcome, decision, model, asked_by, input_summary FROM ai_suggestions WHERE ask_id = $1',
      [id],
    )
  )[0];

beforeAll(async () => {
  test = await startApp([], { services: ON });
  worker = startMailWorker(test, {
    ai: aiSetup(
      { ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2 } as never,
      new SimulatedProvider((request) => (asked.push(request), drafting())),
    )!,
  });
  const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name, portal_enabled) VALUES ('Tuilerie Demandeuse', true) RETURNING id");
  creditorId = creditor!.id;
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Fromagerie Confidentielle') RETURNING id");
  [{ id: caseId }] = (await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-79101', $1, $2, $3) RETURNING id",
    [creditorId, debtor!.id, test.s.officerA],
  )) as [{ id: string }];
  await rows(
    `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, principal_cents, claimed_cents)
     VALUES ($1, $2, 'F-2026-0931', '2026-09-01', '2026-10-01', 4820000, 4820000)`,
    [caseId, creditorId],
  );
  await rows("INSERT INTO creditor_contacts (creditor_id, name, email, is_main) VALUES ($1, 'Claire Besson', 'c.besson@exemple.test', true)", [creditorId]);
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  ({ code } = (await test.call('GET', `/staff/cases/${caseId}/access-code`, { as: 'officerA' })).body as { code: string });
  await set('firm.ia.ia11', 'true');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the draft of a request to the creditor (22/12/2026)', () => {
  it('is asked by whoever acts on the case, from their note, without a name, a contact detail nor an access code', async () => {
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${caseId}`, { as: 'officerA' })).body).creditorRequestAi).toBe(true);
    expect((await ask('', 'MISSING_ATTACHMENT', 'officerB')).status).toBe(404);
    expect((await ask('', 'MISSING_ATTACHMENT', 'director')).status).toBe(403);
    expect((await ask('', 'OTHER')).status).toBe(422);
    const sent = await ask(`Fromagerie Confidentielle (06 12 34 56 78, code ${code}) veut le BL, voir avec Tuilerie Demandeuse et Alba Test`);
    const { id } = sent.body as { id: string };
    expect(await draftOf(id)).toEqual({ waiting: true, last: null });
    expect(await rows('SELECT payload FROM outbox WHERE name = $1', ['creditor-request-draft'])).toEqual([{ payload: { ask: id, by: test.s.officerA } }]);
    await worker.run();
    const request = asked.at(-1)!;
    expect(request.model).toBe('modele-avance');
    expect(request.system).toBe(CREDITOR_REQUEST_SYSTEM);
    for (const secret of ['Fromagerie', 'Tuilerie', 'Alba', '06 12', code]) expect(request.user).not.toContain(secret);
    for (const fact of ['LGR-2026-79101', 'F-2026-0931', 'Pièce manquante', 'veut le BL']) expect(request.user).toContain(fact);
    expect(await draftOf(id)).toEqual({ waiting: false, last: { outcome: 'SUGGESTED', text: DRAFT } });
    // The note is gone, and the journal holds counts only.
    expect(await rows('SELECT 1 FROM creditor_request_asks')).toEqual([]);
    const written = (await line(id))!;
    expect(written).toMatchObject({ feature: 'CREDITOR_REQUEST_DRAFT', outcome: 'SUGGESTED', decision: 'PENDING', asked_by: test.s.officerA });
    expect(written.input_summary).toMatch(/^Note de \d+ caractères, 1 factures ouvertes, \d+ caractères envoyés$/u);
    // Nothing was sent to the creditor.
    expect(await rows('SELECT 1 FROM creditor_requests WHERE case_id = $1', [caseId])).toEqual([]);
    expect((await send('officerB', 'GET', `/ai-draft/${id}`)).status).toBe(404);
    expect((await send('officerA', 'GET', `/ai-draft/${randomUUID()}`)).status).toBe(404);
  });

  it('says in its journal what became of it once the request is sent', async () => {
    const [contact] = await rows<{ id: string }>('SELECT id FROM creditor_contacts WHERE creditor_id = $1', [creditorId]);
    const request = (id: string, text: string, applied: boolean) =>
      send('officerA', 'POST', '', { topic: 'MISSING_ATTACHMENT', text, accounts: 0, contact: contact!.id, draft: { id, applied } });
    for (const [text, applied, decision] of [
      [DRAFT, true, 'ACCEPTED'],
      [`${DRAFT} Bonne journée.`, true, 'MODIFIED'],
      ['Avez-vous le bon de livraison ?', false, 'IGNORED'],
    ] as const) {
      const id = await drafted();
      expect((await request(id, text, applied)).status).toBe(204);
      expect((await line(id))!.decision).toBe(decision);
    }
    // A draft nobody knows stops nothing.
    expect((await request(randomUUID(), 'Avez-vous le bon de livraison ?', true)).status).toBe(204);
  });

  it('is not shown when a guard refuses it, or when it is not a text to send', async () => {
    for (const [text, outcome] of [
      ['Bonjour, sans réponse nous lancerons une saisie.', 'REFUSED_BY_GUARD'],
      ['Bonjour, Fromagerie Confidentielle attend le bon de livraison.', 'REFUSED_BY_GUARD'],
      [`Bonjour, son code est ${code}.`, 'REFUSED_BY_GUARD'],
      ['Bonjour [nom du créancier], merci d’envoyer le bon de livraison.', 'FAILED'],
    ] as const) {
      drafting = () => JSON.stringify({ text });
      expect(await draftOf(await drafted())).toEqual({ waiting: false, last: { outcome, text: null } });
    }
    drafting = () => JSON.stringify({ text: DRAFT });
  });

  it('asks nothing once switched off, over the budget, or on a closed case', async () => {
    const calls = asked.length;
    await set('firm.ia.budget', '"0"');
    const over = await ask();
    if (over.status === 200) {
      await worker.run();
      expect((await draftOf((over.body as { id: string }).id)).last?.outcome).toBe('OVER_BUDGET');
    }
    await rows("DELETE FROM settings WHERE key = 'firm.ia.budget'");
    // Switched off between the request and the worker: the note goes, nothing leaves.
    expect((await ask('Avez-vous le bon de livraison ?')).status).toBe(200);
    await set('firm.ia.ia11', 'false');
    await worker.run();
    expect(await rows('SELECT 1 FROM creditor_request_asks')).toEqual([]);
    expect((await ask()).body).toEqual({ code: 'AI_OFF' });
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${caseId}`, { as: 'officerA' })).body).creditorRequestAi).toBe(false);
    await set('firm.ia.ia11', 'true');
    await rows('UPDATE cases SET status = 'LOST', closed_on = current_date WHERE id = $1', [caseId]);
    expect((await ask()).body).toEqual({ code: 'CASE_CLOSED' });
    expect(asked.length).toBe(calls);
  });
});
