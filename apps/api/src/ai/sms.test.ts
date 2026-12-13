import { smsData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { STOP_NOTICE } from '../modules/sms/sms.controller';
import { Vault } from '../modules/vault/vault';
import { SMS_DRAFT_SYSTEM, smsDraftOutput } from './prompts/sms-draft';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const DRAFT = 'Bonjour, merci pour votre message. Nous étudions votre demande et revenons vers vous rapidement.';

let test: TestApp;
let worker: MailWorker;
let caseId = '';
let creditorId = '';
let code = '';
let numbers = 0;
const asked: CompletionRequest[] = [];
let drafting = (_request: CompletionRequest) => JSON.stringify({ text: DRAFT });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/sms${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const thread = async (id: string, as = 'officerA') => smsData.parse((await call(as, 'GET', '')).body).threads.find((item) => item.id === id);
const on = () =>
  aiSetup(
    { ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2 } as never,
    new SimulatedProvider((request) => (asked.push(request), drafting(request))),
  );
const set = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb', [
    key,
    value,
    test.s.director,
  ]);
/** An SMS conversation of the case from a number of its own: a reminder sent, then the answer of the debtor. */
const receive = async (text: string | ((phone: string) => string)) => {
  numbers += 1;
  const phone = `06988${String(numbers).padStart(5, '0')}`;
  await rows(
    "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'PHONE', 'Mobile', $3, $3, 'VERIFIED', 'IMPORT')",
    [caseId, creditorId, phone],
  );
  const [made] = await rows<{ id: string }>(
    "INSERT INTO conversations (kind, case_id, creditor_id, counterpart, counterpart_name) VALUES ('SMS', $1, $2, $3, '') RETURNING id",
    [caseId, creditorId, phone],
  );
  await rows(
    `INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, counterpart, text, occurred_at, author_id)
     VALUES ($1, $2, $3, 'SMS', 'OUT', 'SENT', $4, 'LEGAREC : 48 200 EUR restent dus. STOP : répondez STOP', now() - interval '1 hour', $5)`,
    [made!.id, caseId, creditorId, phone, test.s.officerA],
  );
  const [exchange] = await rows<{ id: string }>(
    `INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, counterpart, text, occurred_at)
     VALUES ($1, $2, $3, 'SMS', 'IN', 'RECEIVED', $4, $5, now() - interval '1 minute') RETURNING id`,
    [made!.id, caseId, creditorId, phone, typeof text === 'string' ? text : text(phone)],
  );
  return { conversation: made!.id, exchange: exchange!.id, phone };
};
const ask = async (conversation: string, as = 'officerA') => {
  const sent = await call(as, 'POST', `/${conversation}/ai-draft`);
  if (sent.status === 204) await worker.run();
  return sent.status;
};
const journal = (exchange: string) =>
  rows<{ feature: string; outcome: string; decision: string; model: string; prompt_version: string; asked_by: string | null }>(
    'SELECT feature, outcome, decision, model, prompt_version, asked_by FROM ai_suggestions WHERE exchange_id = $1 ORDER BY created_at',
    [exchange],
  );

beforeAll(async () => {
  test = await startApp([], { services: ON });
  worker = startMailWorker(test, { ai: on()! });
  const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('IA SMS') RETURNING id");
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Fromagerie Confidentielle') RETURNING id");
  creditorId = creditor!.id;
  [{ id: caseId }] = (await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-79001', $1, $2, $3) RETURNING id",
    [creditorId, debtor!.id, test.s.officerA],
  )) as [{ id: string }];
  await rows(
    `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, principal_cents, claimed_cents)
     VALUES ($1, $2, 'F-2026-0912', '2026-09-01', '2026-10-01', 4820000, 4820000)`,
    [caseId, creditorId],
  );
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  ({ code } = (await test.call('GET', `/staff/cases/${caseId}/access-code`, { as: 'officerA' })).body as { code: string });
  expect(code).toMatch(/^[A-Z]{4}$/u);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the draft of an answer to an SMS (question 376)', () => {
  it('is asked by whoever acts on the case, written by the advanced model without names, numbers nor access code, and made once', async () => {
    const { conversation, exchange } = await receive(
      (number) => `Bonjour, ici Fromagerie Confidentielle, mon code ${code} ne marche pas, rappelez le ${number}`,
    );
    expect(await thread(conversation)).toMatchObject({ ai: { draft: null, draftable: true } });
    expect(await ask(conversation, 'officerB')).toBe(404);
    expect(await ask(conversation, 'director')).toBe(403);
    const calls = asked.length;
    expect(await ask(conversation)).toBe(204);
    expect(asked.length).toBe(calls + 1);
    const sent = asked.at(-1)!;
    expect(sent.model).toBe('modele-avance');
    expect(sent.system).toBe(SMS_DRAFT_SYSTEM);
    expect(sent.user).not.toMatch(/Fromagerie|069880/iu);
    expect(sent.user).not.toContain(code);
    expect(sent.user).toContain('LGR-2026-79001');
    // What it answers: the reminder sent before it.
    expect(sent.user).toContain('48 200 EUR restent dus');
    expect(await thread(conversation)).toMatchObject({ ai: { draft: DRAFT, draftable: false } });
    // Read by the Director, who does not act on the case: the draft is shown, none may be asked.
    expect((await thread(conversation, 'director'))?.ai).toEqual({ draft: DRAFT, draftable: false });
    expect(await journal(exchange)).toEqual([
      {
        feature: 'SMS_DRAFT',
        outcome: 'SUGGESTED',
        decision: 'PENDING',
        model: 'modele-avance',
        prompt_version: 'brouillon-sms-v2',
        asked_by: test.s.officerA,
      },
    ]);
    // Already written for this SMS: no second call.
    expect(await ask(conversation)).toBe(204);
    expect(asked.length).toBe(calls + 1);
  });

  it('is refused when the drafts are switched off, and for a number that answered STOP', async () => {
    const { conversation, phone } = await receive('Je paierai vendredi.');
    await set('firm.ia.ia3', 'false');
    expect(await call('officerA', 'POST', `/${conversation}/ai-draft`)).toMatchObject({ status: 409, body: { code: 'AI_OFF' } });
    expect((await thread(conversation))?.ai).toBeNull();
    await rows("DELETE FROM settings WHERE key = 'firm.ia.ia3'");
    await rows('INSERT INTO phone_opt_outs (phone) VALUES ($1)', [phone]);
    expect(await call('officerA', 'POST', `/${conversation}/ai-draft`)).toMatchObject({ status: 409, body: { code: 'STOPPED' } });
    expect((await thread(conversation))?.ai).toBeNull();
  });

  it('shows nothing of a proposal that holds an access code or breaks a guard, and asks no other one for that SMS', async () => {
    for (const text of [
      `Bonjour, votre code d'acces est ${code}.`,
      'Bonjour, votre code est KXPM.',
      'Bonjour, sans paiement nous previendrons votre employeur.',
    ]) {
      drafting = () => JSON.stringify({ text });
      const { conversation, exchange } = await receive('Je ne retrouve plus mon code.');
      expect(await ask(conversation)).toBe(204);
      expect((await journal(exchange)).map((row) => row.outcome)).toEqual(['REFUSED_BY_GUARD']);
      expect((await thread(conversation))?.ai).toEqual({ draft: null, draftable: false });
      expect(await call('officerA', 'POST', `/${conversation}/ai-draft`)).toMatchObject({ status: 409, body: { code: 'AI_REFUSED' } });
      expect(await journal(exchange)).toHaveLength(1);
    }
    drafting = () => 'pas du JSON';
    const broken = await receive('Bien reçu.');
    expect(await ask(broken.conversation)).toBe(204);
    expect((await journal(broken.exchange)).map((row) => row.outcome)).toEqual(['FAILED']);
    // A failure may be asked again.
    expect((await thread(broken.conversation))?.ai).toEqual({ draft: null, draftable: true });
    drafting = () => JSON.stringify({ text: DRAFT });
  });

  it('keeps the SMS alphabet and the length of a draft', () => {
    expect(smsDraftOutput.parse({ text: '  Bonjour, c’est noté : « merci ».  ' }).text).toBe('Bonjour, c\'est noté : "merci".');
    expect(smsDraftOutput.safeParse({ text: 'a'.repeat(301) }).success).toBe(false);
  });

  it('says in the journal whether it was sent as it was, changed or left aside', async () => {
    const decision = async (typed: (draft: string) => string, aiDraft?: boolean) => {
      const { conversation, exchange } = await receive('Pouvez-vous me rappeler ?');
      expect(await ask(conversation)).toBe(204);
      const text = `${typed(DRAFT)} ${test.config.DEBTOR_PORTAL_URL.replace(/^https?:\/\//u, '').replace(/\/$/u, '')} ${STOP_NOTICE}`;
      expect((await call('officerA', 'POST', `/${conversation}/messages`, { text, ...(aiDraft ? { aiDraft } : {}) })).status).toBe(204);
      // Answered: no draft offered any more for this SMS.
      expect((await thread(conversation))?.ai).toBeNull();
      return (await journal(exchange))[0]?.decision;
    };
    expect(await decision((draft) => draft, true)).toBe('ACCEPTED');
    expect(await decision((draft) => `${draft} A bientot.`, true)).toBe('MODIFIED');
    expect(await decision(() => 'Bonjour, merci.')).toBe('IGNORED');
  });
});
