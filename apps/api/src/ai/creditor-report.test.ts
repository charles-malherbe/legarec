import { aiJournal, creditorReport } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { readWrittenReport, writtenView } from '../modules/partners/statement-pdf';
import { Vault } from '../modules/vault/vault';
import { Database } from '../platform/database/database';
import { dayOf } from '../platform/format';
import { CREDITOR_REPORT_SYSTEM } from './prompts/creditor-report';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const PROPOSAL = {
  synthesis: 'Ce mois, les créances confiées atteignent 2 345.67 €.',
  actions: 'Le cabinet a relancé les débiteurs par écrit.',
  attention: '',
  recommendations: 'Nous poursuivrons les relances amiables le mois prochain.',
};
let test: TestApp;
let worker: MailWorker;
let jobs: Database;
let creditor = '';
const asked: CompletionRequest[] = [];
let answer = (_request: CompletionRequest) => JSON.stringify(PROPOSAL);
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const send = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, ...(body === undefined ? {} : { body }), headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
/** The month before this one, `2026-11`. */
const lastMonth = () => {
  const [year, month] = dayOf(new Date()).split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
};
const read = async (as = 'director', month = lastMonth()) => {
  const answered = await send(as, 'GET', `/creditor-reports?creditor=${creditor}&month=${month}`);
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  return creditorReport.parse(answered.body);
};
const ask = async (as = 'director') => {
  const sent = await send(as, 'POST', '/creditor-reports/ai', { creditor, month: lastMonth() });
  if (sent.status === 204) await worker.run();
  return sent.status;
};
const set = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, $2::jsonb, $3) ON CONFLICT (key) DO UPDATE SET value = $2::jsonb', [
    key,
    value,
    test.s.director,
  ]);

beforeAll(async () => {
  test = await startApp([], { services: ON });
  const provider = new SimulatedProvider((request) => (asked.push(request), answer(request)));
  worker = startMailWorker(test, { ai: aiSetup({ ...ON, NODE_ENV: 'test', AI_PRICE_INPUT: 1, AI_PRICE_OUTPUT: 2 } as never, provider)! });
  jobs = new Database(test.database.url('jobs'));
  const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Mandant Très Discret SAS') RETURNING id");
  creditor = made!.id;
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Débiteur Confidentiel') RETURNING id");
  const [one] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, opened_on) VALUES ('LGR-2026-77001', $1, $2, $3, 'OVERDUE', current_date - 70) RETURNING id",
    [creditor, debtor!.id, test.s.officerA],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-7', current_date - 90, current_date - 75, 234567, 234567)",
    [one!.id, creditor],
  );
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  await set('firm.ia.ia9', 'true');
});
afterAll(async () => {
  await worker.stop();
  await jobs.close();
  await test.stop();
});

/** « Rapport rédigé au créancier » (question 313): pre-written by the assistant, read, changed and sent by the Director. */
describe('the written report to a creditor', () => {
  it('is the Director’s, the Developer’s (19/12/2026) and the manager’s under the delegation (question 431), for an ended month of a creditor that exists', async () => {
    expect(await read()).toMatchObject({ available: true, status: 'DRAFT', version: 0, attempts: 0, last: null });
    for (const as of ['manager', 'developerAlone'])
      expect((await send(as, 'GET', `/creditor-reports?creditor=${creditor}&month=${lastMonth()}`)).status, as).toBe(200);
    for (const as of ['managerAlone', 'officerA', 'partnerA'])
      expect((await send(as, 'GET', `/creditor-reports?creditor=${creditor}&month=${lastMonth()}`)).status).toBe(403);
    const thisMonth = dayOf(new Date()).slice(0, 7);
    expect((await send('director', 'GET', `/creditor-reports?creditor=${creditor}&month=${thisMonth}`)).status).toBe(404);
    expect((await send('director', 'GET', `/creditor-reports?creditor=${randomUUID()}&month=${lastMonth()}`)).status).toBe(404);
  });

  it('is proposed from the month in figures, without a name nor a reference, and written in the journal', async () => {
    expect(await ask()).toBe(204);
    const request = asked.at(-1)!;
    expect(request.system).toBe(CREDITOR_REPORT_SYSTEM);
    expect(request.model).toBe('modele-avance');
    expect(request.user).toMatch(/2\s345\.67\s€/u);
    expect(request.user).toContain('Dossier 1');
    for (const name of ['Mandant Très Discret', 'Débiteur Confidentiel', 'LGR-2026-77001', 'F-7']) expect(request.user).not.toContain(name);
    const shown = await read();
    expect(shown).toMatchObject({ attempts: 1, last: { outcome: 'SUGGESTED', decision: 'PENDING', parts: PROPOSAL } });
    // Nothing is written into the draft by the assistant: the Director applies it, or not.
    expect(shown.parts).toEqual({ synthesis: '', actions: '', attention: '', recommendations: '' });
    const [line] = await rows<{ prompt_version: string; input_summary: string; cost_micro: string }>(
      'SELECT prompt_version, input_summary, cost_micro::text FROM ai_report_comments WHERE id = $1',
      [shown.last!.id],
    );
    expect(line).toMatchObject({ prompt_version: 'rapport-creancier-v2' });
    expect(line!.input_summary).toMatch(/^1 dossiers, 0 encaissements, \d+ types d’actions, \d+ caractères$/u);
    expect(Number(line!.cost_micro)).toBeGreaterThan(0);
    const journal = aiJournal.parse((await send('director', 'GET', '/ai/journal')).body);
    expect(journal.items.find((item) => item.id === shown.last!.id)).toMatchObject({ feature: 'CREDITOR_REPORT', caseReference: null });
    // Never among the comments of the reports.
    expect((await send('director', 'GET', `/reports/ai-comment?creditor=${creditor}&period=month`)).body).toMatchObject({ attempts: 0 });
    expect((await send('director', 'PUT', `/reports/ai-comment/${shown.last!.id}`, { decision: 'ACCEPTED' })).status).toBe(404);
  });

  it('refuses an answer that threatens, gives a contact detail or is not the expected JSON', async () => {
    for (const [text, outcome] of [
      [JSON.stringify({ ...PROPOSAL, attention: 'Un huissier interviendra.' }), 'REFUSED_BY_GUARD'],
      [JSON.stringify({ ...PROPOSAL, actions: 'Écrivez à contact@exemple.test.' }), 'REFUSED_BY_GUARD'],
      ['Voici le rapport.', 'FAILED'],
    ] as const) {
      answer = () => text;
      await ask();
      expect((await read()).last).toMatchObject({ outcome, parts: null });
    }
    answer = () => JSON.stringify(PROPOSAL);
  });

  it('pauses over the budget, and is not asked once switched off', async () => {
    const calls = asked.length;
    await set('firm.ia.budget', '"0 €"');
    await ask();
    expect(asked.length).toBe(calls);
    expect((await read()).last?.outcome).toBe('OVER_BUDGET');
    await rows("DELETE FROM settings WHERE key = 'firm.ia.budget'");
    await set('firm.ia.ia9', 'false');
    expect((await read()).available).toBe(false);
    expect(await ask()).toBe(409);
    await set('firm.ia.ia9', 'true');
  });

  it('is applied, saved, then sent once confirmed, and joins the monthly report of the creditor', async () => {
    expect(await ask()).toBe(204);
    const { last } = await read();
    expect((await send('director', 'PUT', `/creditor-reports/ai/${last!.id}`, { decision: 'ACCEPTED' })).status).toBe(204);
    const month = lastMonth();
    expect((await send('director', 'PUT', '/creditor-reports', { creditor, month, ...PROPOSAL, synthesis: '' })).status).toBe(204);
    const empty = await read();
    // Without a synthesis, nothing is sent.
    expect((await send('director', 'POST', '/creditor-reports/send', { creditor, month, version: empty.version })).status).toBe(422);
    expect((await send('director', 'PUT', '/creditor-reports', { creditor, month, ...PROPOSAL, synthesis: 'Un mois calme.\nDeux lignes.' })).status).toBe(204);
    const draft = await read();
    expect(draft.version).toBeGreaterThan(empty.version);
    // The text confirmed, or nothing.
    expect((await send('director', 'POST', '/creditor-reports/send', { creditor, month, version: empty.version })).body).toMatchObject({ code: 'CHANGED' });
    // The Developer sends it as the Director would (19/12/2026): the text confirmed, or nothing, for him too.
    expect((await send('developerAlone', 'POST', '/creditor-reports/send', { creditor, month, version: empty.version })).body).toMatchObject({
      code: 'CHANGED',
    });
    // Its space open to two accounts, one still invited: only the active one hears of it.
    await rows('UPDATE creditors SET portal_enabled = true WHERE id = $1', [creditor]);
    await rows(
      "INSERT INTO users (role, status, first_name, last_name, email, creditor_id) VALUES ('CREDITOR', 'ACTIVE', 'Paul', 'Test', 'paul-rapport@exemple.test', $1), ('CREDITOR', 'INVITED', 'Ines', 'Test', 'ines-rapport@exemple.test', $1)",
      [creditor],
    );
    expect((await send('director', 'POST', '/creditor-reports/send', { creditor, month, version: draft.version })).status).toBe(204);
    const sent = await read();
    expect(sent).toMatchObject({ status: 'SENT', parts: { synthesis: 'Un mois calme.\nDeux lignes.' } });
    expect(sent.sent).toMatch(/^\d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}$/u);
    expect(await rows("SELECT entity_id, actor_id FROM audit_log WHERE action = 'CREDITOR_REPORT_SENT' AND entity_id = $1", [creditor])).toEqual([
      { entity_id: creditor, actor_id: test.s.director },
    ]);
    // Announced to each active account of the creditor by « Votre rapport mensuel est disponible » (question 430).
    const accounts = await rows<{ id: string }>(
      "SELECT u.id FROM users u JOIN creditors c ON c.id = u.creditor_id WHERE u.creditor_id = $1 AND u.role = 'CREDITOR' AND u.status = 'ACTIVE' AND c.status = 'ACTIVE' AND c.portal_enabled ORDER BY u.id",
      [creditor],
    );
    expect(accounts.length).toBe(1);
    expect(
      await rows(
        "SELECT actor_id AS id FROM outbox WHERE name = 'report-notice' AND payload ->> 'month' = $1 AND actor_id = ANY($2::uuid[]) ORDER BY actor_id",
        [`${month}-01`, accounts.map((row) => row.id)],
      ),
    ).toEqual(accounts);
    // Nobody announces it again by hand.
    await expect(rows('SELECT app.queue_written_report_notices(id) FROM creditor_reports WHERE creditor_id = $1', [creditor])).rejects.toThrow();
    // Sent, it never changes, and no proposal is asked for it any more.
    expect((await send('director', 'PUT', '/creditor-reports', { creditor, month, ...PROPOSAL })).body).toMatchObject({ code: 'ALREADY_SENT' });
    expect((await send('director', 'POST', '/creditor-reports/send', { creditor, month, version: sent.version })).body).toMatchObject({ code: 'ALREADY_SENT' });
    expect(await ask()).toBe(409);
    // PostgreSQL itself refuses a change of a report sent, even to the Director.
    await expect(rows("UPDATE creditor_reports SET synthesis = 'Autre' WHERE creditor_id = $1", [creditor])).rejects.toThrow(/sent report/u);
    // The monthly report of that month reads it, with the help of the assistant said.
    const from = `${month}-01`;
    const to = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).toISOString().slice(0, 10);
    const written = await jobs.run({ kind: 'worker', job: 'statement-pdf' }, (tx) => readWrittenReport(tx, creditor, from, to));
    expect(written).toMatchObject({ synthesis: 'Un mois calme.\nDeux lignes.', assisted: true });
    const view = writtenView(written!);
    expect(view.parts.map((part) => part.title)).toEqual(['Synthèse', 'Actions menées', 'Recommandations et prochaines étapes']);
    expect(view.parts[0]!.paragraphs).toEqual(['Un mois calme.', 'Deux lignes.']);
    expect(view.note).toMatch(/^Rapport établi par le service recouvrement le \d{2}\/\d{2}\/\d{4}\. Texte préparé avec l’assistant IA du cabinet/u);
    // Not for another period than the whole month.
    expect(await jobs.run({ kind: 'worker', job: 'statement-pdf' }, (tx) => readWrittenReport(tx, creditor, from, from))).toBeNull();
  });
});
