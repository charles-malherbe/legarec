import { aiJournal, reportTemplatesData, reportTemplateSuggestion } from '@legarec/contracts';
import { unzipSync, strFromU8 } from 'fflate';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { REPORT_TEMPLATE_SYSTEM } from '../../ai/prompts/report-template';
import { aiSetup, SimulatedProvider, type CompletionRequest } from '../../ai/provider';
import { Vault } from '../vault/vault';
import { reportView } from './report-pdf';

const ON = {
  AI_ENABLED: 'true',
  IA_MODELE_RAPIDE: 'modele-rapide',
  IA_MODELE_AVANCE: 'modele-avance',
  AI_PROVIDER: 'simulated',
  AI_PRICE_INPUT: '1',
  AI_PRICE_OUTPUT: '2',
};
const TEMPLATE = {
  name: 'Rapport mensuel par créancier',
  period: 'quarter',
  sections: ['OUTCOMES', 'KEY_FIGURES'],
  sheets: [
    { sheet: 'AMOUNTS', columns: ['RECOVERED', 'PERIOD'] },
    { sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] },
  ],
};
const PROPOSAL = {
  name: 'Rapport mensuel par créancier',
  period: 'month',
  sections: ['KEY_FIGURES', 'AMOUNTS', 'OUTCOMES'],
  sheets: [{ sheet: 'KEY_FIGURES', columns: ['LABEL', 'VALUE'] }],
  unavailable: ['AGED_BALANCE', 'PAYMENT_PLANS'],
};
let test: TestApp;
let worker: MailWorker;
const asked: CompletionRequest[] = [];
let answer = (_request: CompletionRequest) => JSON.stringify(PROPOSAL);
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const send = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, ...(body === undefined ? {} : { body }), headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const list = async (as = 'officerA') => {
  const answered = await send(as, 'GET', '/report-templates');
  expect(answered.status, JSON.stringify(answered.body)).toBe(200);
  return reportTemplatesData.parse(answered.body);
};
const add = async (as: string, body: unknown = TEMPLATE) => {
  const made = await send(as, 'POST', '/report-templates', body);
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return (made.body as { id: string }).id;
};
const proposal = async (id: string, as = 'officerA') => reportTemplateSuggestion.parse((await send(as, 'GET', `/report-templates/ai/${id}`)).body);
const ask = async (request: string, as = 'officerA') => {
  const sent = await send(as, 'POST', '/report-templates/ai', { request });
  if (sent.status !== 200) return { status: sent.status, id: '' };
  const { id } = sent.body as { id: string };
  return { status: sent.status, id };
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
  await rows("INSERT INTO creditors (name) VALUES ('Boulangerie Confidentielle')");
  const id = randomUUID();
  await rows("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'IA_API_KEY', $2)", [id, new Vault(test.config).seal(id, 'cle-de-test')]);
  await set('firm.ia.ia10', 'true');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

/** Templates of the reports (17/12/2026): the firm's, built from the catalogue only, by hand or proposed by the assistant. */
describe('a template of the reports', () => {
  it('is added by whoever reads the reports, read by all of them, changed or removed by its author, the Director or the manager', async () => {
    expect((await send('developer', 'GET', '/report-templates')).status).toBe(403);
    const id = await add('officerA');
    const shown = (await list('officerB')).templates.find((item) => item.id === id);
    expect(shown).toMatchObject({ ...TEMPLATE, editable: false });
    expect((await list('officerA')).templates.find((item) => item.id === id)?.editable).toBe(true);
    expect((await list('manager')).templates.find((item) => item.id === id)?.editable).toBe(true);
    // Another officer changes nothing of it.
    expect((await send('officerB', 'PUT', `/report-templates/${id}`, { ...TEMPLATE, name: 'Autre' })).status).toBe(403);
    expect((await send('officerB', 'DELETE', `/report-templates/${id}`)).status).toBe(403);
    // Nor does an officer who announces more than they are: PostgreSQL knows them as an officer.
    const other = await add('officerB');
    expect((await send('liar', 'DELETE', `/report-templates/${other}`)).status).toBe(403);
    expect((await send('director', 'PUT', `/report-templates/${id}`, { ...TEMPLATE, name: 'Rapport trimestriel' })).status).toBe(204);
    expect(await rows('SELECT name, updated_by FROM report_templates WHERE id = $1', [id])).toEqual([
      { name: 'Rapport trimestriel', updated_by: test.s.director },
    ]);
    // Audited without its name.
    expect(await rows("SELECT action, params FROM audit_log WHERE entity_id = $1 AND action LIKE 'REPORT_TEMPLATE_%' ORDER BY occurred_at", [id])).toEqual([
      { action: 'REPORT_TEMPLATE_ADDED', params: {} },
      { action: 'REPORT_TEMPLATE_CHANGED', params: {} },
    ]);
    expect((await send('officerA', 'DELETE', `/report-templates/${id}`)).status).toBe(204);
    expect((await send('officerA', 'DELETE', `/report-templates/${id}`)).status).toBe(404);
  });

  it('holds only blocks of the catalogue, each once', async () => {
    for (const wrong of [
      { ...TEMPLATE, sections: ['AGED_BALANCE'] },
      { ...TEMPLATE, sections: ['TEAM', 'TEAM'] },
      { ...TEMPLATE, sections: [] },
      { ...TEMPLATE, sheets: [{ sheet: 'TEAM', columns: ['LABEL'] }] },
      { ...TEMPLATE, sheets: [{ sheet: 'CASES', columns: ['NAME'] }] },
      { ...TEMPLATE, sheets: [TEMPLATE.sheets[0], TEMPLATE.sheets[0]] },
      { ...TEMPLATE, name: 'Un\nnom' },
    ])
      expect((await send('director', 'POST', '/report-templates', wrong)).status, JSON.stringify(wrong)).toBe(422);
  });

  it('shapes the Excel export and the PDF, on the figures of whoever asks', async () => {
    const id = await add('manager');
    const file = await send('officerA', 'GET', `/reports/export?creditor=all&period=month&template=${id}`);
    expect(file.status).toBe(200);
    const book = unzipSync(new Uint8Array(file.body as Uint8Array));
    expect(strFromU8(book['xl/workbook.xml']!)).toContain('<sheet name="Confié et recouvré" sheetId="1" r:id="rId1"/><sheet name="Chiffres clés" sheetId="2"');
    const first = strFromU8(book['xl/worksheets/sheet1.xml']!);
    expect(first.indexOf('Recouvré (€)')).toBeLessThan(first.indexOf('Période'));
    expect(first).not.toContain('Confié (€)');
    expect((await send('officerA', 'GET', `/reports/export?creditor=all&period=month&template=${randomUUID()}`)).status).toBe(404);
    // The PDF: asked with the template, written by the worker; a template removed meanwhile gives none.
    const pdf = await send('officerA', 'POST', '/reports/pdf', { creditor: 'all', period: 'month', template: id });
    expect(pdf.status, JSON.stringify(pdf.body)).toBe(200);
    expect(await rows('SELECT template_id FROM report_pdfs WHERE id = $1', [(pdf.body as { id: string }).id])).toEqual([{ template_id: id }]);
    await worker.run();
    const written = await send('officerA', 'GET', `/reports/pdfs/${(pdf.body as { id: string }).id}/file`);
    expect(written.status).toBe(200);
    expect((await send('officerA', 'POST', '/reports/pdf', { creditor: 'all', period: 'month', template: randomUUID() })).status).toBe(404);
    const again = await send('officerA', 'POST', '/reports/pdf', { creditor: 'all', period: 'month', template: id });
    await rows('DELETE FROM report_templates WHERE id = $1', [id]);
    await worker.run();
    expect(await send('officerA', 'GET', `/reports/pdfs/${(again.body as { id: string }).id}/file`)).toMatchObject({
      status: 409,
      body: { code: 'NOT_AVAILABLE' },
    });
  });

  it('prints the parts of the template in its order, under its name', () => {
    const data = {
      scope: 'GLOBAL' as const,
      periods: {
        month: { text: 'Décembre 2026 (au 17/12)', kpis: [], bars: [] },
        quarter: { text: '4e trimestre 2026 (au 17/12)', kpis: [], bars: [] },
        year: { text: 'Année 2026 (au 17/12)', kpis: [], bars: [] },
      },
      outcomes: [],
      promisesKept: null,
      team: [],
      unassigned: { month: 0, quarter: 0, year: 0 },
      scheduled: [],
    };
    const standard = reportView(data, 'month', null, '2026-12-17');
    expect(standard.parts.map((part) => Object.entries(part).find(([, on]) => on)?.[0])).toEqual(['keyFigures', 'comment', 'amounts', 'outcomes', 'team']);
    const shaped = reportView(data, 'month', null, '2026-12-17', null, '2026-12-17', { name: 'Synthèse du mois', sections: ['TEAM', 'KEY_FIGURES'] });
    expect(shaped.parts.map((part) => Object.entries(part).find(([, on]) => on)?.[0])).toEqual(['team', 'keyFigures']);
    expect(shaped.title).toBe('Synthèse du mois · Décembre 2026');
  });

  it('may be the template of a scheduled report, and then cannot be removed', async () => {
    const id = await add('officerA');
    const made = await send('director', 'POST', '/reports/scheduled', { title: 'Synthèse', frequency: 'MONTHLY', recipients: [test.s.manager], template: id });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(
      (await send('director', 'POST', '/reports/scheduled', { title: 'Synthèse', frequency: 'MONTHLY', recipients: [test.s.manager], template: randomUUID() }))
        .status,
    ).toBe(422);
    expect((await send('officerA', 'DELETE', `/report-templates/${id}`)).status).toBe(409);
    const scheduled = (await send('director', 'GET', '/reports?creditor=all')).body as { scheduled: { id: string; template?: string | null }[] };
    expect(scheduled.scheduled.find((item) => item.id === (made.body as { id: string }).id)?.template).toBe(id);
  });
});

/** « Créer un modèle avec l’IA »: one sentence and the catalogue leave, nothing of the firm; nothing is saved without a click. */
describe('a template proposed by the assistant', () => {
  it('sends the sentence, masked, and the catalogue only; shows the proposal to whoever asked', async () => {
    expect((await list()).ai).toBe(true);
    const { status, id } = await ask(
      'Rapport mensuel pour Créancier ALPHA-MARK, suivi par Remi Test, dossiers au-dessus de 5 000 €, écrire à x@exemple.fr, avec la balance âgée',
    );
    expect(status).toBe(200);
    expect(await proposal(id)).toEqual({ waiting: true, last: null });
    await worker.run();
    const request = asked.at(-1)!;
    expect(request.system).toBe(REPORT_TEMPLATE_SYSTEM);
    expect(request.model).toBe('modele-rapide');
    for (const secret of ['ALPHA-MARK', 'Remi', '5 000', 'x@exemple.fr']) expect(request.user).not.toContain(secret);
    expect(request.user).toContain('balance âgée');
    const shown = await proposal(id);
    expect(shown).toMatchObject({
      waiting: false,
      last: { outcome: 'SUGGESTED', decision: 'PENDING', unavailable: ['AGED_BALANCE', 'PAYMENT_PLANS'], template: { name: PROPOSAL.name, period: 'month' } },
    });
    // The sentence is gone; the journal keeps its length only.
    expect(await rows('SELECT 1 FROM report_template_asks')).toEqual([]);
    const [line] = await rows<{ id: string; input_summary: string; period: string; prompt_version: string }>(
      'SELECT id, input_summary, period, prompt_version FROM ai_report_comments WHERE ask_id = $1',
      [id],
    );
    expect(line).toMatchObject({ period: 'month', prompt_version: 'modele-rapport-v1' });
    expect(line!.input_summary).toMatch(/^Une phrase de \d+ caractères, \d+ caractères envoyés$/u);
    const journal = aiJournal.parse((await send('director', 'GET', '/ai/journal')).body);
    expect(journal.items.find((item) => item.id === line!.id)).toMatchObject({ feature: 'REPORT_TEMPLATE', caseReference: null });
    // Never a comment of the period: the comment of the reports shows none of it.
    expect(((await send('officerA', 'GET', '/reports/ai-comment?creditor=all&period=month')).body as { attempts: number }).attempts).toBe(0);
    // Each one their own.
    expect((await send('manager', 'GET', `/report-templates/ai/${id}`)).status).toBe(404);
    expect((await send('manager', 'PUT', `/report-templates/ai/${id}`, { decision: 'ACCEPTED' })).status).toBe(404);
    expect((await send('officerA', 'PUT', `/report-templates/ai/${id}`, { decision: 'ACCEPTED' })).status).toBe(204);
    expect((await proposal(id)).last?.decision).toBe('ACCEPTED');
    // Nothing was saved by it.
    expect(await rows("SELECT 1 FROM report_templates WHERE name = 'Rapport mensuel par créancier' AND period = 'month'")).toEqual([]);
  });

  it('refuses an answer outside the catalogue, a name in its title, or what is not JSON', async () => {
    for (const [text, outcome] of [
      [JSON.stringify({ ...PROPOSAL, sections: ['AGED_BALANCE'] }), 'FAILED'],
      [JSON.stringify({ ...PROPOSAL, sheets: [{ sheet: 'CASES', columns: ['NAME'] }] }), 'FAILED'],
      [JSON.stringify({ ...PROPOSAL, extra: 'x' }), 'FAILED'],
      [JSON.stringify({ ...PROPOSAL, name: 'Rapport de Remi Test' }), 'REFUSED_BY_GUARD'],
      ['Voici un modèle.', 'FAILED'],
    ] as const) {
      answer = () => text;
      const { id } = await ask('Un rapport mensuel avec les chiffres clés');
      await worker.run();
      expect((await proposal(id)).last, text).toMatchObject({ outcome, template: null });
    }
    answer = () => JSON.stringify(PROPOSAL);
  });

  it('pauses over the budget, and is neither offered nor asked once switched off', async () => {
    const calls = asked.length;
    await set('firm.ia.budget', '"0 €"');
    const { id } = await ask('Un rapport mensuel avec les chiffres clés');
    await worker.run();
    expect(asked.length).toBe(calls);
    expect((await proposal(id)).last?.outcome).toBe('OVER_BUDGET');
    await rows("DELETE FROM settings WHERE key = 'firm.ia.budget'");
    await set('firm.ia.ia10', 'false');
    expect((await list()).ai).toBe(false);
    expect((await ask('Un rapport mensuel avec les chiffres clés')).status).toBe(409);
    // Manual creation stays.
    await add('officerA', { ...TEMPLATE, name: 'Fait à la main' });
    await set('firm.ia.ia10', 'true');
    expect((await send('developer', 'POST', '/report-templates/ai', { request: 'Un rapport mensuel avec les chiffres clés' })).status).toBe(403);
  });
});
