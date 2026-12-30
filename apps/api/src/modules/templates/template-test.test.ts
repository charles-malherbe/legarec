import { firmGroups } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { PLACEHOLDER } from '../../platform/pdf/pdf';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const send = (as: string, id: string) => test.call('POST', `/staff/templates/${id}/test`, { as, headers: { 'idempotency-key': randomUUID() } });
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« M’envoyer un test » of a template (question 210)', () => {
  it('is for whoever imports templates, for an e-mail or an SMS', async () => {
    expect((await send('officerA', 'relance-email-1')).status).toBe(403);
    // The Developer imports templates as the Director (19/12/2026): let through, then refused for what he lacks, as the Director would be.
    expect((await send('developer', 'relance-email-1')).status).toBe((await send('director', 'relance-email-1')).status);
    expect((await send('manager', 'inconnu')).status).toBe(404);
    // An SMS goes to one's personal mobile: without one in Mon compte, nothing to send it to.
    expect((await send('manager', 'sms')).body).toEqual({ code: 'NO_MOBILE' });
    expect((await send('manager', 'amiable')).body).toEqual({ code: 'NOT_AVAILABLE' });
  });

  it('waits for the values of the firm, then leaves to the address of whoever asked, with the values of the preview', async () => {
    const fields = firmGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'cabinet')!
      .blocks.flatMap((block) => block.fields);
    const placeholders = fields.filter((item) => PLACEHOLDER.test(item.value ?? ''));
    if (placeholders.length) expect((await send('manager', 'relance-email-1')).body).toEqual({ code: 'FIRM_INCOMPLETE' });
    const samples: Record<string, string> = {
      siren: '732829007',
      iban: 'FR7630001007941234567890185',
      bic: 'BDFEFRPP',
      address: '12 rue de la Paix, 75002 Paris',
    };
    for (const field of placeholders) await setFirm(field.id, samples[field.id] ?? 'Valeur du cabinet');
    expect((await send('manager', 'relance-email-1')).status).toBe(204);
    await worker.run();
    const [mine] = await rows<{ email: string }>('SELECT email FROM users WHERE id = $1', [test.s.manager]);
    expect(worker.templateTests).toHaveLength(1);
    const [message] = worker.templateTests.splice(0);
    expect(message!.to).toBe(mine!.email);
    expect(message!.subject).toBe('Test – Relance de paiement : facture(s) F-2026-0712, F-2026-0745 et F-2026-0790 en attente de règlement');
    expect(message!.html).toContain('M. Julien Garnier');
    expect(message!.html).toContain('FR7630001007941234567890185');
    expect(message!.html).not.toMatch(PLACEHOLDER);
  });

  it('sends an SMS template to the personal mobile of whoever asked, with the values of the preview (11/12/2026)', async () => {
    await rows("UPDATE users SET personal_mobile = '+33612345678' WHERE id = $1", [test.s.manager]);
    try {
      expect((await send('manager', 'sms')).status).toBe(204);
      await worker.run();
      const [sent] = worker.smsApi.sent.splice(0);
      expect(sent!.to).toBe('+33612345678');
      expect(sent!.text).toMatch(/^Test : /u);
      expect(sent!.text).toContain('STOP');
      expect(sent!.text).not.toMatch(PLACEHOLDER);
      expect(sent!.text).not.toContain('{{');
      expect(worker.templateTests).toEqual([]);
    } finally {
      await rows('UPDATE users SET personal_mobile = NULL WHERE id = $1', [test.s.manager]);
    }
  });

  it('refuses a template added by the firm while its text is still between brackets', async () => {
    const created = await test.call('POST', '/staff/templates', {
      as: 'manager',
      body: { name: `Essai ${randomUUID().slice(0, 8)}`, kind: 'EMAIL' },
      headers: { 'idempotency-key': randomUUID() },
    });
    const { id } = created.body as { id: string };
    expect((await send('manager', id)).body).toEqual({ code: 'TEMPLATE_INCOMPLETE' });
  });
});
