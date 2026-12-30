import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { PdfRenderer, PLACEHOLDER } from '../../platform/pdf/pdf';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris' }).format(new Date());

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

const caseWithTransfer = async () => {
  const [creditor] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Crédit Horizon') RETURNING id");
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Paul Meunier') RETURNING id");
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ('LGR-2026-90001', $1, $2, $3) RETURNING id",
    [creditor!.id, debtor!.id, test.s.officerA],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'CH-1', '2026-09-01', '2026-10-01', 21500, 21500)",
    [made!.id, creditor!.id],
  );
  const answer = await test.call('POST', `/staff/cases/${made!.id}/payments`, {
    as: 'officerA',
    body: { method: 'TRANSFER', amount: 21500, receivedOn: today, label: 'VIR MEUNIER', reconciled: true },
    headers: { 'idempotency-key': randomUUID() },
  });
  expect(answer.status).toBe(204);
  return made!.id;
};

describe('the PDF of a receipt', () => {
  it('waits while a value of the firm is between brackets, then is written once', async () => {
    const id = await caseWithTransfer();
    await worker.run().catch(() => undefined);
    expect(await rows('SELECT document_id FROM receipts WHERE case_id = $1', [id])).toEqual([{ document_id: null }]);
    for (const [key, value] of [
      ['firm.cabinet.siren', '732829007'],
      ['firm.cabinet.address', '10 rue de la Paix, 75002 Paris'],
    ])
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [key, value, test.s.director]);
    await rows(
      "UPDATE outbox SET failed_at = NULL, failure = NULL, done_at = NULL, published_at = NULL, started_at = NULL, claimed_at = NULL, run_at = NULL WHERE name = 'receipt-pdf'",
    );
    await worker.run();
    const [receipt] = await rows<{ document_id: string | null }>('SELECT document_id FROM receipts WHERE case_id = $1', [id]);
    expect(receipt!.document_id).not.toBeNull();
    expect(await rows('SELECT category, source, scan_status, kind, case_id FROM documents WHERE id = $1', [receipt!.document_id])).toEqual([
      { category: 'RECEIPT', source: 'GENERATED', scan_status: 'CLEAN', kind: 'PDF', case_id: id },
    ]);
    const file = await test.call('GET', `/staff/documents/${receipt!.document_id}/file`, { as: 'officerA' });
    expect(file.status).toBe(200);
    expect(new TextDecoder().decode((file.body as Uint8Array).slice(0, 5))).toBe('%PDF-');
    await expect(rows('UPDATE receipts SET document_id = NULL WHERE case_id = $1', [id])).rejects.toThrow(/never changes/u);
  });

  it('is written for a payment the Developer made final, with his rights, as is the PDF of his plan (19/12/2026)', async () => {
    // The values of the firm the two PDF print, out of their brackets.
    for (const [key, value] of [
      ['firm.cabinet.siren', '732829007'],
      ['firm.cabinet.address', '10 rue de la Paix, 75002 Paris'],
      ['firm.cabinet.holder', 'Legarec'],
      ['firm.cabinet.iban', 'FR76 3000 6000 0112 3456 7890 189'],
      ['firm.cabinet.bic', 'AGRIFRPP'],
      ['firm.cabinet.bankName', 'Banque Test'],
      ['firm.cabinet.chequePayee', 'Legarec'],
      ['firm.cabinet.chequeAddress', '10 rue de la Paix, 75002 Paris'],
      ['firm.cabinet.email', 'dossiers@cabinet.example'],
    ])
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
        key,
        value,
        test.s.director,
      ]);
    const [creditor] = await rows<{ id: string }>(
      "INSERT INTO creditors (name, siren, address, postal_code, city) VALUES ('Crédit Délégué', '552100554', '1 rue du Port', '69003', 'Lyon') RETURNING id",
    );
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Lucie Garnier') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, debtor_address, debtor_postal_code, debtor_city) VALUES ('LGR-2026-90002', $1, $2, $3, '12 rue des Forges', '21000', 'Dijon') RETURNING id",
      [creditor!.id, debtor!.id, test.s.officerA],
    );
    await rows(
      "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'LG-1', '2026-09-01', '2026-10-01', 60000, 60000)",
      [made!.id, creditor!.id],
    );
    const ask = (path: string, body: unknown) => test.call('POST', path, { as: 'developer', body, headers: { 'idempotency-key': randomUUID() } });
    const paid = { method: 'TRANSFER', amount: 30000, receivedOn: today, label: 'VIR GARNIER', reconciled: true };
    expect((await ask(`/staff/cases/${made!.id}/payments`, paid)).status).toBe(204);
    expect((await ask('/staff/payment-plans', { caseId: made!.id, months: 3, method: 'TRANSFER', expected: 30000 })).status).toBe(200);
    const printed = vi.spyOn(PdfRenderer.prototype, 'render');
    await worker.run();
    // The address, the phone and the SIREN of the firm on both (26/12/2026), then its site or, on a plan, its e-mail (30/12/2026).
    expect(printed).toHaveBeenCalledTimes(2);
    for (const [html] of printed.mock.calls)
      // The creditor and the debtor with their address, the creditor with its SIREN (30/12/2026).
      for (const mention of [
        '10 rue de la Paix, 75002 Paris',
        '01 87 88 02 98',
        '732 829 007',
        '1 rue du Port, 69003 Lyon',
        'SIREN 552 100 554',
        '12 rue des Forges, 21000 Dijon',
      ])
        // The foot of the page is a CSS string: its « @ » is escaped.
        expect(html.replace(/[\u00a0\u202f]/gu, ' ').replaceAll('\\40 ', '@')).toContain(mention);
    const feet = printed.mock.calls.map(([html]) => html.replaceAll('\\40 ', '@'));
    expect(feet.filter((html) => html.includes('· www.legarec.fr'))).toHaveLength(1);
    expect(feet.filter((html) => html.includes('· dossiers@cabinet.example'))).toHaveLength(1);
    printed.mockRestore();
    // Run with the rights of the Developer, read again, in his own name (19/12/2026): nothing refused.
    expect(
      await rows("SELECT name, acting_for::text, done_at IS NOT NULL AS done, failure FROM outbox WHERE queue = 'pdf' AND actor_id = $1 ORDER BY name", [
        test.s.developer,
      ]),
    ).toEqual([
      { name: 'plan-pdf', acting_for: null, done: true, failure: null },
      { name: 'receipt-pdf', acting_for: null, done: true, failure: null },
    ]);
    expect(await rows('SELECT document_id IS NOT NULL AS written FROM receipts WHERE case_id = $1', [made!.id])).toEqual([{ written: true }]);
    expect(await rows('SELECT document_id IS NOT NULL AS written FROM payment_plans WHERE case_id = $1', [made!.id])).toEqual([{ written: true }]);
  });

  it('knows a value between brackets', () => {
    for (const text of ['SIREN [SIREN]', '[ADRESSE DU CABINET]', '[HÉBERGEUR : nom, adresse, téléphone]']) expect(PLACEHOLDER.test(text), text).toBe(true);
    for (const text of ['Facture [x]', 'Quittance n° Q-2026-00001']) expect(PLACEHOLDER.test(text), text).toBe(false);
  });
});
