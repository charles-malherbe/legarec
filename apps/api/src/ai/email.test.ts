import { mailboxData } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { Vault } from '../modules/vault/vault';
import { Database } from '../platform/database/database';
import { sweepIncomingEmails } from './email.jobs';
import { EMAIL_DRAFT_SYSTEM } from './prompts/email-draft';
import { EMAIL_TRIAGE_SYSTEM } from './prompts/email-triage';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const SENDER = 'j.ferrand@batiplus.example';
const SORTED = {
  category: 'PAYMENT_PLAN',
  summary: 'Le débiteur confirme un virement de 18 600 € et demande d’étaler le solde sur quatre mensualités.',
  facts: [
    { k: 'Promesse', v: '18 600 € le 28/11/2026' },
    { k: 'Demande', v: 'Échéancier en 4 mensualités pour 29 600 €' },
  ],
  actions: ['Créer un échéancier', 'Enregistrer la promesse'],
};
const DRAFT = 'Bonjour,\n\nMerci pour votre message. Nous notons votre virement et soumettons votre demande d’échéancier au créancier.';
const TEXT =
  'Bonjour Madame,\n\nJe vous confirme le virement de 18 600 € au plus tard le 28/11. Pour le solde, pouvons-nous étaler sur quatre mois ? ' +
  'Mon IBAN : FR76 3000 6000 0112 3456 7890 189, joignable au 06 12 34 56 78.\n\nJulien Ferrand, Bâtiplus Confidentiel';

let test: TestApp;
let worker: MailWorker;
let jobs: Database;
let caseId = '';
let creditorId = '';
const asked: CompletionRequest[] = [];
let sorting = (_request: CompletionRequest) => JSON.stringify(SORTED);
let drafting = (_request: CompletionRequest) => JSON.stringify({ text: DRAFT });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff/emails${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const thread = async (id: string, as = 'officerA') => mailboxData.parse((await call(as, 'GET', '')).body).threads.find((item) => item.id === id);
const on = () =>
  aiSetup(
    { ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2 } as never,
    new SimulatedProvider((request) => (asked.push(request), request.system === EMAIL_DRAFT_SYSTEM ? drafting(request) : sorting(request))),
  );
const sweep = (setup = on) => sweepIncomingEmails(setup, (work) => jobs.run({ kind: 'worker', job: 'ai-email-triage' }, work));
const set = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb', [
    key,
    value,
    test.s.director,
  ]);
/** A message received some minutes ago: in a conversation of its own, with the case or none, unless one is given. */
const receive = async ({
  text = TEXT,
  minutesAgo = 1,
  conversation,
  withCase = true,
  on = caseId,
}: { text?: string; minutesAgo?: number; conversation?: string; withCase?: boolean; on?: string } = {}) => {
  const [made] = conversation
    ? [{ id: conversation }]
    : await rows<{ id: string }>(
        `INSERT INTO conversations (kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject)
         SELECT 'EMAIL', $1, $2, id, $3, 'Julien Ferrand', 'Re: Relance' FROM mailboxes WHERE protected RETURNING id`,
        [withCase ? on : null, withCase ? creditorId : null, SENDER],
      );
  const [exchange] = await rows<{ id: string }>(
    `INSERT INTO exchanges (conversation_id, case_id, creditor_id, channel, direction, state, mailbox_id, counterpart, subject, text, occurred_at)
     SELECT v.id, v.case_id, v.creditor_id, 'EMAIL', 'IN', 'RECEIVED', v.mailbox_id, v.counterpart, 'Re: Relance', $2, now() - make_interval(mins => $3)
     FROM conversations v WHERE v.id = $1 RETURNING id`,
    [made!.id, text, minutesAgo],
  );
  return { conversation: made!.id, exchange: exchange!.id };
};
const queued = async (exchange: string) =>
  Number(
    (await rows<{ n: string }>("SELECT count(*) AS n FROM outbox WHERE queue = 'ai' AND name = 'email-triage' AND payload ->> 'exchange' = $1", [exchange]))[0]!
      .n,
  );
const journal = (exchange: string) =>
  rows<{ feature: string; outcome: string; decision: string; model: string; prompt_version: string; asked_by: string | null }>(
    'SELECT feature, outcome, decision, model, prompt_version, asked_by FROM ai_suggestions WHERE exchange_id = $1 ORDER BY created_at',
    [exchange],
  );
/** Received and sorted: the conversation, its message, and its sorting in the journal. */
const sortedMessage = async () => {
  const message = await receive();
  await sweep();
  await worker.run();
  return message;
};

beforeAll(async () => {
  test = await startApp([], { services: ON });
  worker = startMailWorker(test, { ai: on()! });
  jobs = new Database(test.database.url('jobs'));
  const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('IA Delta') RETURNING id");
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Bâtiplus Confidentiel') RETURNING id");
  creditorId = creditor!.id;
  [{ id: caseId }] = (await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-78001', $1, $2, $3) RETURNING id",
    [creditorId, debtor!.id, test.s.officerA],
  )) as [{ id: string }];
  await rows(
    `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, principal_cents, claimed_cents)
     VALUES ($1, $2, 'F-2026-0712', '2026-09-01', '2026-10-01', 4820000, 4820000)`,
    [caseId, creditorId],
  );
  await rows(
    "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, source) VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'VERIFIED', 'IMPORT')",
    [caseId, creditorId, SENDER],
  );
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'AI_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  // The claims officer A answers from their own mailbox at OVH.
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
  await jobs.close();
  await worker.stop();
  await test.stop();
});

describe('the sorting of an e-mail received', () => {
  it('is asked once, for the last message of a conversation with an open case, never for one without a case', async () => {
    const first = await receive({ minutesAgo: 30 });
    const last = await receive({ conversation: first.conversation, minutesAgo: 2 });
    const alone = await receive({ withCase: false });
    await sweep();
    await sweep();
    expect([await queued(first.exchange), await queued(last.exchange), await queued(alone.exchange)]).toEqual([0, 1, 0]);
    const calls = asked.length;
    await worker.run();
    expect(asked.length).toBe(calls + 1);
    const sent = asked.at(-1)!;
    expect(sent.model).toBe('modele-rapide');
    expect(sent.system).toBe(EMAIL_TRIAGE_SYSTEM);
    // Neither the name of the debtor or of the sender, nor their bank data, phone or address.
    expect(sent.user).not.toMatch(/Bâtiplus|Ferrand|FR76|06 12 34|batiplus\.example/iu);
    expect(sent.user).toContain('[IBAN MASQUÉ]');
    expect(sent.user.startsWith('<message>')).toBe(true);
    expect(sent.user).toContain('LGR-2026-78001');
    expect(await journal(last.exchange)).toEqual([
      { feature: 'EMAIL_TRIAGE', outcome: 'SUGGESTED', decision: 'PENDING', model: 'modele-rapide', prompt_version: 'tri-email-v1', asked_by: null },
    ]);
    // Sorted: never asked again.
    await sweep();
    expect(await queued(last.exchange)).toBe(1);
  });

  it('is shown with the message, its category proposed while the conversation has none, and never recorded', async () => {
    const { conversation } = await sortedMessage();
    const shown = await thread(conversation);
    expect(shown?.category).toBe('PAYMENT_PLAN');
    expect(shown?.ai).toMatchObject({ summary: SORTED.summary, actions: SORTED.actions, categoryProposed: true, draft: null, draftable: true });
    expect(shown?.ai?.facts).toEqual([{ k: 'Dossier rattaché', v: 'Bâtiplus Confidentiel · LGR-2026-78001' }, ...SORTED.facts]);
    expect(await rows('SELECT category, recategorized FROM conversations WHERE id = $1', [conversation])).toEqual([
      { category: 'OTHER', recategorized: false },
    ]);
    // Read by the Director, who does not act on the case: shown, no draft to ask.
    expect((await thread(conversation, 'director'))?.ai).toMatchObject({ summary: SORTED.summary, draftable: false });
    // Not read by the other claims officer.
    expect(await thread(conversation, 'officerB')).toBeUndefined();
  });

  it('keeps the choice of a colleague in its journal: accepted when the same, modified otherwise, once', async () => {
    const kept = await sortedMessage();
    expect((await call('officerA', 'PUT', `/${kept.conversation}/category`, { category: 'PAYMENT_PLAN' })).status).toBe(204);
    expect((await journal(kept.exchange))[0]?.decision).toBe('ACCEPTED');
    const changed = await sortedMessage();
    expect((await call('officerA', 'PUT', `/${changed.conversation}/category`, { category: 'DISPUTE' })).status).toBe(204);
    expect((await call('officerA', 'PUT', `/${changed.conversation}/category`, { category: 'PAYMENT' })).status).toBe(204);
    expect(await rows('SELECT decision, decided_by FROM ai_suggestions WHERE exchange_id = $1', [changed.exchange])).toEqual([
      { decision: 'MODIFIED', decided_by: test.s.officerA },
    ]);
    const shown = await thread(changed.conversation);
    expect(shown).toMatchObject({ category: 'PAYMENT', recategorized: true, ai: { categoryProposed: false } });
  });

  it('shows nothing of an answer that breaks a guard or is not what was asked', async () => {
    sorting = () => JSON.stringify({ ...SORTED, summary: 'Prévenir son employeur et envoyer un huissier.' });
    const guarded = await sortedMessage();
    sorting = () => 'pas du JSON';
    const broken = await sortedMessage();
    sorting = () => JSON.stringify(SORTED);
    expect((await journal(guarded.exchange)).map((row) => row.outcome)).toEqual(['REFUSED_BY_GUARD']);
    expect((await journal(broken.exchange)).map((row) => row.outcome)).toEqual(['FAILED']);
    // The draft may still be asked; nothing of the sorting is shown, the category stays the conversation's.
    expect(await thread(guarded.conversation)).toMatchObject({ category: 'OTHER', ai: { summary: '', facts: [], actions: [], categoryProposed: false } });
  });

  it('queues nothing when the AI is off, the feature switched off, the budget spent, without a key, or for a closed case', async () => {
    const waiting = await receive();
    expect(await sweep(() => null)).toBe(0);
    await set('firm.ia.ia2', 'false');
    expect(await sweep()).toBe(0);
    await rows("DELETE FROM settings WHERE key = 'firm.ia.ia2'");
    await set('firm.ia.budget', '"0 €"');
    expect(await sweep()).toBe(0);
    await rows("DELETE FROM settings WHERE key = 'firm.ia.budget'");
    await rows("UPDATE vault_secrets SET status = 'REVOKE_PENDING' WHERE name = 'AI_API_KEY'");
    expect(await sweep()).toBe(0);
    await rows("UPDATE vault_secrets SET status = 'VALID' WHERE name = 'AI_API_KEY'");
    expect(await queued(waiting.exchange)).toBe(0);
    // Older than two days: no longer sorted.
    const old = await receive({ minutesAgo: 49 * 60 });
    await sweep();
    expect(await queued(old.exchange)).toBe(0);
    expect(await queued(waiting.exchange)).toBe(1);
    await worker.run();
    // Queued, then its case closed: nothing leaves.
    const [closing] = await rows<{ id: string }>(
      `WITH debtor AS (INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Débiteur clos') RETURNING id)
       INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) SELECT 'LGR-2026-78002', $1, debtor.id, $2 FROM debtor RETURNING id`,
      [creditorId, test.s.officerA],
    );
    const late = await receive({ on: closing!.id });
    await sweep();
    expect(await queued(late.exchange)).toBe(1);
    await rows("UPDATE cases SET closed_on = current_date, status = 'SETTLED' WHERE id = $1", [closing!.id]);
    const calls = asked.length;
    await worker.run();
    expect(asked.length).toBe(calls);
    expect(await journal(late.exchange)).toEqual([]);
    expect(await rows("SELECT failure FROM outbox WHERE name = 'email-triage' AND payload ->> 'exchange' = $1", [late.exchange])).toEqual([
      { failure: 'CASE_CLOSED' },
    ]);
  });
});

describe('the draft of an answer', () => {
  const ask = async (conversation: string, as = 'officerA') => {
    const sent = await call(as, 'POST', `/${conversation}/ai-draft`);
    if (sent.status === 204) await worker.run();
    return sent.status;
  };

  it('is asked by whoever acts on the case, written by the advanced model, shown, and made once', async () => {
    const { conversation, exchange } = await sortedMessage();
    expect(await ask(conversation, 'officerB')).toBe(404);
    expect(await ask(conversation, 'director')).toBe(403);
    const calls = asked.length;
    expect(await ask(conversation)).toBe(204);
    expect(asked.length).toBe(calls + 1);
    const sent = asked.at(-1)!;
    expect(sent.model).toBe('modele-avance');
    expect(sent.user).not.toMatch(/Bâtiplus|Ferrand|FR76|06 12 34/iu);
    expect(await thread(conversation)).toMatchObject({ ai: { draft: DRAFT, draftable: false } });
    expect((await journal(exchange)).map((row) => [row.feature, row.outcome, row.asked_by])).toEqual([
      ['EMAIL_TRIAGE', 'SUGGESTED', null],
      ['EMAIL_DRAFT', 'SUGGESTED', test.s.officerA],
    ]);
    // Already written for this message: no second call.
    expect(await ask(conversation)).toBe(204);
    expect(asked.length).toBe(calls + 1);
  });

  it('is refused for a conversation without a case, and when the drafts are switched off', async () => {
    const { conversation } = await sortedMessage();
    await set('firm.ia.ia3', 'false');
    expect(await ask(conversation)).toBe(409);
    expect((await thread(conversation))?.ai?.draftable).toBe(false);
    await rows("DELETE FROM settings WHERE key = 'firm.ia.ia3'");
    // Without a case, the shared mailbox is handled by the Collection manager: nothing to send for it.
    const alone = await receive({ withCase: false });
    expect(await ask(alone.conversation, 'manager')).toBe(422);
    expect(await ask(alone.conversation)).toBe(404);
  });

  it('stops after a guard refuses one, and says in the journal whether it was sent as it was, changed or left aside', async () => {
    drafting = () => JSON.stringify({ text: 'Bonjour,\n\nSans paiement, nous contacterons votre employeur.' });
    const refused = await sortedMessage();
    expect(await ask(refused.conversation)).toBe(204);
    expect(await thread(refused.conversation)).toMatchObject({ ai: { draft: null, draftable: false } });
    drafting = () => JSON.stringify({ text: DRAFT });
    const decision = async (text: string, aiDraft?: boolean) => {
      const { conversation, exchange } = await sortedMessage();
      expect(await ask(conversation)).toBe(204);
      expect((await call('officerA', 'POST', `/${conversation}/replies`, { text, statement: false, ...(aiDraft ? { aiDraft } : {}) })).status).toBe(204);
      return (await rows<{ decision: string }>("SELECT decision FROM ai_suggestions WHERE exchange_id = $1 AND feature = 'EMAIL_DRAFT'", [exchange]))[0]
        ?.decision;
    };
    expect(await decision(`<p>${DRAFT.replaceAll('\n\n', '</p><p>')}</p>`, true)).toBe('ACCEPTED');
    expect(await decision(`${DRAFT}\n\nÀ bientôt.`, true)).toBe('MODIFIED');
    expect(await decision('Bonjour, merci.')).toBe('IGNORED');
  });
});
