import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { formatCents } from '@legarec/contracts';
import { renderPage, Report } from '@legarec/documents';
import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { charteAssets } from '../../platform/pdf/charte';
import { reportView } from './report-pdf';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const ask = (as: string, body: unknown) => test.call('POST', '/staff/reports/pdf', { as, body });
const asked = async (as: string, body: unknown = { creditor: 'all', period: 'month' }) => {
  const answer = await ask(as, body);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return (answer.body as { id: string }).id;
};
const file = (as: string, id: string) => test.call('GET', `/staff/reports/pdfs/${id}/file`, { as });

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

/** « Générer le PDF » of Rapports (question 272): the figures of the screen, written by the worker, read once by whoever asked. */
describe('the PDF of the reports', () => {
  it('is asked by whoever reads the reports, for a creditor they may read, and read once by whoever asked', async () => {
    // The Developer reads the reports as the Director (19/12/2026).
    const developers = await asked('developerAlone');
    expect((await ask('director', { creditor: randomUUID(), period: 'month' })).status).toBe(404);
    expect((await ask('director', { creditor: 'md', period: 'month' })).status).toBe(404);
    expect((await ask('director', { creditor: 'all', period: 'week' })).status).toBe(422);
    const id = await asked('officerA');
    expect(await file('officerA', id)).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    expect((await file('director', id)).status).toBe(404);
    await worker.run();
    const answer = await file('officerA', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(answer.headers.get('content-type')).toBe('application/pdf');
    expect(answer.headers.get('content-disposition')).toMatch(/^attachment; filename="rapport-\d{4}-\d{2}\.pdf"$/u);
    expect(
      Buffer.from(answer.body as Uint8Array)
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'REPORT_PDF_DOWNLOADED' AND actor_id = $1", [test.s.officerA])).toHaveLength(1);
    // Read once: then nothing.
    expect((await file('officerA', id)).status).toBe(404);
    expect((await file('officerA', developers)).status).toBe(404);
    expect((await file('developerAlone', developers)).status).toBe(200);
    // Asking again removes the former request: one at most for each colleague.
    const first = await asked('manager', { creditor: 'all', period: 'year' });
    await asked('manager', { creditor: 'all', period: 'quarter' });
    expect((await file('manager', first)).status).toBe(404);
    expect(await rows('SELECT count(*)::int AS count FROM report_pdfs WHERE requested_by = $1', [test.s.manager])).toEqual([{ count: 1 }]);
  });

  it('prints the figures of the period as the charte writes them, the team over that period', () => {
    const view = reportView(
      {
        scope: 'PERSONAL',
        periods: {
          month: {
            text: 'Novembre 2026',
            kpis: [{ label: 'Recouvré', value: '12 400 €', delta: '+8 %', tone: 'good', change: { percent: 12.4, versus: 'octobre' } }],
            bars: [{ label: 'Nov.', entrusted: 5_000_000, recovered: 1_240_000 }],
          },
          quarter: { text: 'T4 2026', kpis: [], bars: [] },
          year: { text: '2026', kpis: [], bars: [] },
        },
        outcomes: [{ label: 'Soldés', percent: 62, tone: 'success' }],
        promisesKept: null,
        team: [
          {
            id: 'a',
            name: 'Hugo Benali',
            cases: 41,
            overdueReminders: 2,
            kept: null,
            rate: 24.5,
            // The figures of the period that is printed, no other.
            periods: {
              month: { calls: 12, promises: 3, promisedAmount: 90_000, reminders: 1_250, recovered: 1_240_000 },
              quarter: { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 },
              year: { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 },
            },
          },
        ],
        unassigned: { month: 0, quarter: 0, year: 0 },
        scheduled: [],
      },
      'month',
      'Matériaux Delta',
      '2026-12-05',
    );
    expect(view).toMatchObject({
      kicker: 'Rapport mensuel',
      title: 'Rapport du mois · Novembre 2026',
      span: 'Du 1er décembre 2026 au 5 décembre 2026',
      scope: 'Matériaux Delta · vos dossiers',
      madeOn: '5 décembre 2026',
      teamTitle: 'Vos résultats',
      comment: null,
    });
    // Without its cents, a figure stays as the screen says it.
    expect(view.kpis).toEqual([{ label: 'Recouvré', value: '12 400 €', delta: '+8 %', tone: 'good', change: '+12,4\u00a0% vs octobre', width: null }]);
    const euros = (cents: number) => formatCents(cents, { decimals: 'always' });
    expect(view.bars).toEqual([
      { label: 'Nov.', entrusted: euros(5_000_000), recovered: euros(1_240_000), rate: '24,8 %', entrustedWidth: 100, recoveredWidth: 25 },
    ]);
    // One line: no total, no total of the team (11/12/2026).
    expect(view.barsTotal).toBeNull();
    expect(view.teamTotal).toBeNull();
    expect(view.outcomes).toEqual([{ label: 'Soldés', value: '62 %', width: 62 }]);
    expect(view.promisesKept).toBeNull();
    expect(view.team).toEqual([
      {
        name: 'Hugo Benali',
        cases: '41',
        calls: '12',
        promises: '3',
        reminders: (1_250).toLocaleString('fr-FR'),
        recovered: euros(1_240_000),
        kept: '—',
        rate: '24,5 %',
      },
    ]);
  });
  it('adds the totals of the period and of the team, and draws the bars against the largest amount (11/12/2026)', () => {
    const none = { calls: 0, promises: 0, promisedAmount: 0, reminders: 0, recovered: 0 };
    const month = {
      text: 'T4 2026',
      kpis: [{ label: 'Recouvré', value: '1 €', delta: '−3 %', tone: 'bad' as const }],
      bars: [
        { label: 'Oct.', entrusted: 400_000, recovered: 100_000 },
        { label: 'Nov.', entrusted: 0, recovered: 200_000 },
      ],
    };
    const view = reportView(
      {
        scope: 'GLOBAL',
        periods: { month, quarter: month, year: month },
        outcomes: [{ label: 'Soldés', percent: 33.3, tone: 'success' }],
        promisesKept: 50,
        team: [
          {
            id: 'a',
            name: 'Hugo Benali',
            cases: 2,
            overdueReminders: 0,
            kept: null,
            rate: 25,
            periods: { month: none, quarter: { ...none, calls: 5, promises: 1, reminders: 4, recovered: 100_000 }, year: none },
          },
          {
            id: 'b',
            name: 'Sarah Morel',
            cases: 3,
            overdueReminders: 0,
            kept: null,
            rate: 10,
            periods: { month: none, quarter: { ...none, calls: 6, promises: 2, reminders: 3, recovered: 200_000 }, year: none },
          },
        ],
        unassigned: { month: 0, quarter: 0, year: 0 },
        scheduled: [],
      },
      'quarter',
      null,
      '2026-12-05',
    );
    const euros = (cents: number) => formatCents(cents, { decimals: 'always' });
    expect(view.kpis[0]?.tone).toBe('bad');
    expect(view.bars.map((item) => [item.rate, item.entrustedWidth, item.recoveredWidth])).toEqual([
      ['25 %', 100, 25],
      ['—', 0, 50],
    ]);
    expect(view.barsTotal).toEqual({ entrusted: euros(400_000), recovered: euros(300_000), rate: '75 %' });
    expect(view.outcomes).toEqual([{ label: 'Soldés', value: '33,3 %', width: 33 }]);
    expect(view.promisesKept).toBe('50 %');
    // The sum of the lines of the period printed.
    expect(view.teamTotal).toEqual({ cases: '5', calls: '11', promises: '3', reminders: '7', recovered: euros(300_000) });
  });
  it('lays the report out as the model of the cabinet, in Poppins, and fetches nothing', () => {
    const templates = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));
    const brand = charteAssets(templates);
    const logo = readFileSync(fileURLToPath(new URL('../../../../../infra/media/marque/legarec-logo-horizontal-couleur.png', import.meta.url)));
    expect(brand.logo).toBe(`data:image/png;base64,${logo.toString('base64')}`);
    const data = { scope: 'GLOBAL' as const, outcomes: [], promisesKept: null, team: [], unassigned: { month: 0, quarter: 0, year: 0 }, scheduled: [] };
    const year = { text: '2026', kpis: [{ label: 'Recouvré', value: '12 400 €', delta: '3 paiements', tone: 'good' as const }], bars: [] };
    const html = renderPage(
      createElement(Report, {
        assets: brand,
        data: reportView({ ...data, periods: { month: year, quarter: year, year } }, 'year', null, '2026-12-06', {
          paragraphs: ['Une année régulière.'],
          by: 'Hugo Benali',
          on: '2026-12-06',
        }),
      }),
    );
    expect(html).not.toMatch(/https?:\/\//u);
    // The bold of the models for the titles, as every PDF: Lora is no longer used.
    expect(html).toContain("font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
    expect(html).not.toContain("'Lora'");
    // Its parts numbered by the page: « 1. Commentaire de la période ».
    expect(html).toContain("content: counter(part) '. ';");
    const printed = html
      .replace(/<style>[\s\S]*?<\/style>/gu, '')
      .replace(/<[^>]+>/gu, ' ')
      .replace(/\s+/gu, ' ');
    expect(printed).toContain(
      'Rapport annuel Rapport de l’année · 2026 Période Du 1er janvier 2026 au 6 décembre 2026 Périmètre Tous les créanciers · tous les dossiers Édité le 6 décembre 2026 12 400 € Recouvré 3 paiements Commentaire de la période Une année régulière.',
    );
    expect(printed).toContain('LEGAREC · Cabinet de recouvrement · Document interne au cabinet');
    // A part without figures says so, rather than an empty table (11/12/2026).
    expect(printed).toContain('Aucune créance confiée ni aucun paiement sur la période.');
    expect(printed).toContain('Aucun dossier clos sur ce périmètre.');
    // The gold of the charte never colours a text.
    expect(html).not.toMatch(/(?:^|[^-])color:\s*#FCBE03/iu);
  });
});
