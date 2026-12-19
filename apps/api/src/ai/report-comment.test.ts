import { aiJournal, reportComment } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../test/app';
import { startMailWorker, type MailWorker } from '../../test/worker';
import { Vault } from '../modules/vault/vault';
import { reportView } from '../modules/reports/report-pdf';
import { REPORT_COMMENT_SYSTEM } from './prompts/report-comment';
import { aiSetup, SimulatedProvider, type CompletionRequest } from './provider';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
let test: TestApp;
let worker: MailWorker;
let creditor = '';
const asked: CompletionRequest[] = [];
let answer = (_request: CompletionRequest) =>
  JSON.stringify({ paragraphs: ['Les créances confiées ce mois atteignent 1 234.56 €.', 'Aucun paiement n’est encore reçu.'] });
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const send = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, ...(body === undefined ? {} : { body }), headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const read = async (as = 'officerA', period = 'month', of = creditor) => {
  const answered = await send(as, 'GET', `/reports/ai-comment?creditor=${of}&period=${period}`);
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  return reportComment.parse(answered.body);
};
const ask = async (as = 'officerA', period = 'month') => {
  const sent = await send(as, 'POST', '/reports/ai-comment', { creditor, period });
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
  const [made] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Rapport Confidentiel SAS') RETURNING id");
  creditor = made!.id;
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', 'Débiteur Très Secret') RETURNING id");
  const [one] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ('LGR-2026-88001', $1, $2, $3, 'OVERDUE') RETURNING id",
    [creditor, debtor!.id, test.s.officerA],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', current_date - 75, current_date - 45, 123456, 123456)",
    [one!.id, creditor],
  );
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  await set('firm.ia.ia8', 'true');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

/** « Commentaire de la période » of Rapports (06/12/2026): proposed by the assistant from figures only, applied by a person. */
describe('the comment of a report', () => {
  it('is asked by whoever reads the reports, sent as figures only, and kept for them alone', async () => {
    expect(await read()).toEqual({ available: true, attempts: 0, last: null });
    expect(await ask()).toBe(204);
    const request = asked.at(-1)!;
    expect(request.system).toBe(REPORT_COMMENT_SYSTEM);
    expect(request.model).toBe('modele-rapide');
    // The amounts of the period, never a name: neither the creditor, nor the debtor, nor a colleague.
    expect(request.user).toContain('1 234.56 €');
    for (const name of ['Rapport Confidentiel', 'Débiteur Très Secret', 'LGR-2026-88001', 'Benali']) expect(request.user).not.toContain(name);
    const shown = await read();
    expect(shown).toMatchObject({ available: true, attempts: 1, last: { outcome: 'SUGGESTED', decision: 'PENDING' } });
    expect(shown.last?.paragraphs).toHaveLength(2);
    // Each one their own: the manager sees none of it, and decides nothing of it.
    expect((await read('manager')).attempts).toBe(0);
    expect((await send('manager', 'PUT', `/reports/ai-comment/${shown.last!.id}`, { decision: 'ACCEPTED' })).status).toBe(404);
    // In the journal, as figures: never the text sent.
    const [line] = await rows<{ input_summary: string; prompt_version: string; cost_micro: string }>(
      'SELECT input_summary, prompt_version, cost_micro::text FROM ai_report_comments WHERE id = $1',
      [shown.last!.id],
    );
    expect(line).toMatchObject({ prompt_version: 'commentaire-rapport-v2' });
    expect(line!.input_summary).toMatch(/^\d+ indicateurs, \d+ sous-périodes, \d+ caractères$/u);
    expect(Number(line!.cost_micro)).toBeGreaterThan(0);
    // In the journal of Paramètres › Assistant IA, without any case; counted in the budget of the month.
    const journal = aiJournal.parse((await send('director', 'GET', '/ai/journal')).body);
    expect(journal.items.find((item) => item.id === shown.last!.id)).toMatchObject({ feature: 'REPORT_COMMENT', caseReference: null, outcome: 'SUGGESTED' });
    expect(journal.monthSpentMicro).toBeGreaterThanOrEqual(Number(line!.cost_micro));
  });

  it('is applied, undone and ignored by whoever asked, who and when set by PostgreSQL', async () => {
    const { last } = await read();
    const decide = (decision: string) => send('officerA', 'PUT', `/reports/ai-comment/${last!.id}`, { decision });
    const state = async () =>
      (await rows<{ decision: string; decided_by: string | null }>('SELECT decision, decided_by FROM ai_report_comments WHERE id = $1', [last!.id]))[0];
    expect((await decide('ACCEPTED')).status).toBe(204);
    expect(await state()).toEqual({ decision: 'ACCEPTED', decided_by: test.s.officerA });
    expect((await decide('PENDING')).status).toBe(204);
    expect(await state()).toEqual({ decision: 'PENDING', decided_by: null });
    expect((await decide('IGNORED')).status).toBe(204);
    expect((await read()).last?.decision).toBe('IGNORED');
    expect((await decide('REPORTED')).status).toBe(422);
  });

  it('refuses an answer that threatens, gives a contact detail or is not the expected JSON', async () => {
    for (const [text, outcome] of [
      [JSON.stringify({ paragraphs: ['Sans paiement, un huissier interviendra.'] }), 'REFUSED_BY_GUARD'],
      [JSON.stringify({ paragraphs: ['Écrivez à contact@exemple.test pour en parler.'] }), 'REFUSED_BY_GUARD'],
      ['Voici mon commentaire.', 'FAILED'],
    ] as const) {
      answer = () => text;
      await ask();
      expect((await read()).last).toMatchObject({ outcome, paragraphs: [] });
    }
  });

  it('pauses over the budget, and is neither offered nor asked once switched off', async () => {
    const calls = asked.length;
    await set('firm.ia.budget', '"0 €"');
    await ask();
    expect(asked.length).toBe(calls);
    expect((await read()).last?.outcome).toBe('OVER_BUDGET');
    await rows("DELETE FROM settings WHERE key = 'firm.ia.budget'");
    await set('firm.ia.ia8', 'false');
    expect((await read()).available).toBe(false);
    expect(await ask()).toBe(409);
    await set('firm.ia.ia8', 'true');
    // Nobody who does not read the reports asks one (the Developer reads them since 19/12/2026).
    expect((await send('partnerA', 'POST', '/reports/ai-comment', { creditor: 'all', period: 'month' })).status).toBe(403);
  });

  it('goes into the PDF as applied, with who checked it, written as the charte says', () => {
    const view = reportView(
      {
        scope: 'GLOBAL',
        periods: {
          month: {
            text: 'Décembre 2026 (au 06/12)',
            kpis: [{ label: 'Recouvré', value: '1 251 €', delta: '2 paiements', tone: 'neutral', cents: 125_050 }],
            bars: [],
          },
          quarter: { text: '4e trimestre 2026 (au 06/12)', kpis: [], bars: [] },
          year: { text: 'Année 2026 (au 06/12)', kpis: [], bars: [] },
        },
        outcomes: [],
        promisesKept: null,
        team: [],
        unassigned: { month: 0, quarter: 0, year: 0 },
        scheduled: [],
      },
      'month',
      null,
      '2026-12-06',
      { paragraphs: ['Un mois régulier.'], by: 'Hugo Benali', on: '2026-12-06' },
    );
    expect(view.comment).toEqual({
      paragraphs: ['Un mois régulier.'],
      note: 'Proposé par l’IA à partir des seuls chiffres de la période, relu et validé par Hugo Benali le 6 décembre 2026.',
    });
    expect(view.kpis[0]?.value).toBe('1 250.50 €');
    expect(view).toMatchObject({ title: 'Rapport du mois · Décembre 2026', span: 'Du 1er décembre 2026 au 6 décembre 2026', madeOn: '6 décembre 2026' });
  });
});
