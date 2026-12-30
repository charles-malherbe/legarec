import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Database } from '../../platform/database/database';
import { PdfRenderer } from '../../platform/pdf/pdf';
import { ribValues, ribView, ribWriter } from './rib';

let test: TestApp;
let database: Database;
const pdf = new PdfRenderer();
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const setting = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    key,
    value,
    test.s.director,
  ]);
// Each test from its own network: the limit of the route is counted by network.
const rib = () => test.call('GET', '/debtor/limited/rib/file', { headers: { 'x-forwarded-for': `10.${randomBytes(3).join('.')}` } });

beforeAll(async () => {
  test = await startApp();
  database = new Database(test.database.url('jobs'));
});
afterAll(async () => {
  await pdf.close();
  await database.close();
  await test.stop();
});

/** « Télécharger le RIB (PDF) » of the payment space (question 273): one file, the same for everyone, written by the worker. */
describe('the RIB of the payment space', () => {
  const write = ribWriter(pdf, fileURLToPath(new URL('../../../templates/pdf/', import.meta.url)));
  const asWorker: Parameters<ReturnType<typeof ribWriter>>[0] = (work) => database.run({ kind: 'worker', job: 'rib-pdf' }, work);

  it('waits for the values of the firm, then for the worker, then is the same PDF for anyone', async () => {
    await setting('firm.cabinet.iban', '[IBAN DU COMPTE DÉDIÉ]');
    expect(await write(asWorker)).toBe(false);
    expect(await rib()).toMatchObject({ status: 409, body: { code: 'FIRM_INCOMPLETE' } });

    await setting('firm.cabinet.name', 'LEGAREC');
    await setting('firm.cabinet.holder', 'LEGAREC – compte dédié');
    await setting('firm.cabinet.iban', 'FR7630006000011234567890189');
    await setting('firm.cabinet.bic', 'agrifrpp');
    expect(await rib()).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    expect(await write(asWorker)).toBe(true);
    // Once written, nothing more until a value changes.
    expect(await write(asWorker)).toBe(false);
    const answer = await rib();
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toBe('application/pdf');
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="rib-legarec.pdf"');

    // Another IBAN: the former RIB is never served again, then replaced.
    await setting('firm.cabinet.iban', 'FR7610107001011234567890129');
    expect(await rib()).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    expect(await write(asWorker)).toBe(true);
    expect((await rib()).status).toBe(200);
    expect(await rows('SELECT values_sha256 FROM firm_ribs')).toHaveLength(1);

    // Its address, its phone, its e-mail and its SIREN are printed too (26/12/2026): the payment space finds the RIB of the new ones.
    for (const [key, value] of [
      ['address', '10 rue de la Paix, 75002 Paris'],
      ['phone', '01 23 45 67 89'],
      ['email', 'recouvrement@cabinet.example'],
      ['siren', '732829007'],
      // Its bank, its legal form and its RCS (29/12/2026).
      ['bankName', 'Banque Exemple'],
      ['legalForm', 'SAS au capital de 10 000 €'],
      ['rcs', 'RCS Paris 732 829 007'],
    ] as const) {
      await setting(`firm.cabinet.${key}`, value);
      expect(await rib(), key).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
      expect(await write(asWorker), key).toBe(true);
      expect((await rib()).status, key).toBe(200);
    }
  });

  it('prints the account alone, grouped, and nothing of any case', () => {
    const values = ribValues([
      { key: 'firm.cabinet.name', value: 'LEGAREC' },
      { key: 'firm.cabinet.holder', value: 'LEGAREC – compte dédié' },
      { key: 'firm.cabinet.iban', value: 'FR7630006000011234567890189' },
      { key: 'firm.cabinet.bic', value: 'agrifrpp' },
    ])!;
    // Its phone and its e-mail are those of the catalogue until changed; its address and its SIREN, still between brackets, stay out.
    const firm = { name: 'LEGAREC', address: '', phone: '01 87 88 02 98', email: 'recouvrement@legarec.fr', siren: '', legalForm: '', rcs: '' };
    expect(ribView(values)).toEqual({ firm, holder: 'LEGAREC – compte dédié', bank: '', iban: 'FR76 3000 6000 0112 3456 7890 189', bic: 'AGRIFRPP' });
    expect(ribValues([{ key: 'firm.cabinet.name', value: 'LEGAREC' }])).toBeNull();
  });
});
