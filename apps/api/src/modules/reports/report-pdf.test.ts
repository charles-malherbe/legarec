import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { formatCents } from '@legarec/contracts';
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
    expect((await ask('developer', { creditor: 'all', period: 'month' })).status).toBe(403);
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
    // Asking again removes the former request: one at most for each colleague.
    const first = await asked('manager', { creditor: 'all', period: 'year' });
    await asked('manager', { creditor: 'all', period: 'quarter' });
    expect((await file('manager', first)).status).toBe(404);
    expect(await rows('SELECT count(*)::int AS count FROM report_pdfs WHERE requested_by = $1', [test.s.manager])).toEqual([{ count: 1 }]);
  });

  it('prints the figures of the period as the export, a dash for what the telephony does not tell', () => {
    const view = reportView(
      {
        scope: 'PERSONAL',
        periods: {
          month: {
            text: 'Novembre 2026',
            kpis: [{ label: 'Recouvré', value: '12 400 €', delta: '+8 %', tone: 'good' }],
            bars: [{ label: 'Nov.', entrusted: 5_000_000, recovered: 1_240_000 }],
          },
          quarter: { text: 'T4 2026', kpis: [], bars: [] },
          year: { text: '2026', kpis: [], bars: [] },
        },
        outcomes: [{ label: 'Soldés', percent: 62, tone: 'success' }],
        promisesKept: null,
        team: [{ id: 'a', name: 'Hugo Benali', cases: 41, calls: null, promises: 3, recovered: 1_240_000, rate: 24.5 }],
        scheduled: [],
      },
      'month',
      'Matériaux Delta',
      '2026-12-05',
    );
    expect(view).toMatchObject({
      title: 'Rapport du mois',
      text: 'Novembre 2026',
      scope: 'Matériaux Delta · vos dossiers',
      madeOn: '05/12/2026',
      teamTitle: 'Vos résultats',
    });
    const euros = (cents: number) => formatCents(cents, { decimals: 'never' });
    expect(view.bars).toEqual([{ label: 'Nov.', entrusted: euros(5_000_000), recovered: euros(1_240_000) }]);
    expect(view.outcomes).toEqual([{ label: 'Soldés', value: '62 %' }]);
    expect(view.team).toEqual([{ name: 'Hugo Benali', cases: '41', calls: '—', promises: '3', recovered: euros(1_240_000), rate: '24,5 %' }]);
  });
});
