import { legalNotice } from '@legarec/contracts';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';

let test: TestApp;
beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());
const PATHS = ['/staff/legal-notice', '/partner/legal-notice', '/debtor/legal-notice'];

it('says nothing of what the firm has not typed, then what it typed, on the three portals and to anyone', async () => {
  await test.database.admin.query('DELETE FROM settings');
  for (const path of PATHS) {
    const answer = await test.call('GET', path);
    expect(answer.status).toBe(200);
    expect(Object.values(legalNotice.parse(answer.body)).every((value) => value === null)).toBe(true);
  }
  const typed = { siren: '732829320', legalForm: 'SARL au capital de 1 000 €', host: '[NOM DE L’HÉBERGEUR]', iban: 'GB82 WEST 1234 5698 7654 32' };
  for (const [field, value] of Object.entries(typed))
    await test.database.admin.query('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [
      `firm.cabinet.${field}`,
      value,
      test.s.director,
    ]);
  for (const path of PATHS) {
    const { body } = await test.call('GET', path);
    expect(body).toMatchObject({ siren: '732829320', legalForm: 'SARL au capital de 1 000 €', host: null, rcs: null });
    // The bank account is never part of it.
    expect(JSON.stringify(body)).not.toContain('WEST');
  }
});
