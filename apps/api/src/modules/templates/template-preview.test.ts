import { firmGroups, templatePreviewAsked } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Database } from '../../platform/database/database';
import { PLACEHOLDER } from '../../platform/pdf/pdf';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const ask = (as: string, template: string, sample = 'bp') =>
  test.call('POST', `/staff/templates/${template}/preview`, { as, body: { sample }, headers: { 'idempotency-key': randomUUID() } });
const asked = async (as: string, template: string, sample = 'bp') => {
  const answer = await ask(as, template, sample);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return templatePreviewAsked.parse(answer.body).id;
};
const file = (as: string, id: string) => test.call('GET', `/staff/templates/previews/${id}/file`, { as });
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);
const placeholders = () =>
  firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')!
    .blocks.flatMap((block) => block.fields)
    .filter((item) => PLACEHOLDER.test(item.value ?? ''));

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« Télécharger l’aperçu (PDF) » of a template', () => {
  it('is refused for an unknown template or example, and read by whoever asked alone', async () => {
    expect((await ask('officerA', 'inconnu')).status).toBe(404);
    // A text message waits for its mention « STOP » (lot R).
    expect(await ask('officerA', 'sms')).toMatchObject({ status: 409, body: { code: 'NOT_AVAILABLE' } });
    expect(await ask('officerA', 'amiable', 'aucun')).toMatchObject({ status: 422 });
    const id = await asked('officerA', 'amiable');
    // Written by the worker: not before.
    expect(await file('officerA', id)).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    expect((await file('officerB', id)).status).toBe(404);
    expect((await file('director', id)).status).toBe(404);
    // Asking again removes the former one: one at most for each colleague.
    const again = await asked('officerA', 'ferme');
    expect((await file('officerA', id)).status).toBe(404);
    expect(await rows('SELECT count(*)::int AS count FROM template_previews WHERE requested_by = $1', [test.s.officerA])).toEqual([{ count: 1 }]);
    expect(await rows('SELECT template_code FROM template_previews WHERE id = $1', [again])).toEqual([{ template_code: 'ferme' }]);
  });

  it('waits for the values of the firm, then is a PDF of the example under a neutral name', async () => {
    const missing = placeholders();
    if (missing.length) {
      const id = await asked('manager', 'amiable');
      await worker.run();
      expect(await file('manager', id)).toMatchObject({ status: 409, body: { code: 'FIRM_INCOMPLETE' } });
    }
    const samples: Record<string, string> = {
      siren: '732829007',
      iban: 'FR7630001007941234567890185',
      bic: 'BDFEFRPP',
      address: '12 rue de la Paix, 75002 Paris',
    };
    for (const field of missing) await setFirm(field.id, samples[field.id] ?? 'Valeur du cabinet');
    // An invoice and a contract too (13/12/2026): the example printed as an issued document.
    for (const template of ['amiable', 'relance-email-1', 'fac-com', 'con-convention']) {
      const id = await asked('manager', template);
      await worker.run();
      const answer = await file('manager', id);
      expect(answer.status, `${template} ${JSON.stringify(answer.status === 200 ? '' : answer.body)}`).toBe(200);
      expect(answer.headers.get('content-type')).toBe('application/pdf');
      expect(answer.headers.get('content-disposition')).toBe('attachment; filename="apercu.pdf"');
      expect(
        Buffer.from(answer.body as Uint8Array)
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');
    }
  });

  it('cannot be written by the team: the worker alone writes the PDF', async () => {
    const database = new Database(test.database.url('app'));
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    try {
      await expect(database.run(manager, (tx) => tx.$executeRaw`UPDATE template_previews SET status = 'READY', pdf = '\\x00'::bytea`)).rejects.toThrow(
        /permission denied/u,
      );
    } finally {
      await database.close();
    }
  });
});
