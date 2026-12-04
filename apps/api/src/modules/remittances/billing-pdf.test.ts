import { billingPdfAsked } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Database } from '../../platform/database/database';
import { billingView, type BillingPrint } from './billing-pdf.jobs';

let test: TestApp;
let worker: MailWorker;
let number = 7_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const ask = (as: string, document: string) => test.call('POST', `/staff/billing/${document}/pdf`, { as, headers: { 'idempotency-key': randomUUID() } });
const asked = async (as: string, document: string) => {
  const answer = await ask(as, document);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return billingPdfAsked.parse(answer.body).id;
};
const file = (as: string, id: string) => test.call('GET', `/staff/billing/pdfs/${id}/file`, { as });
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);
const FIRM = {
  name: 'LEGAREC',
  address: '10 rue de la Paix, 75002 Paris',
  phone: '01 87 88 02 98',
  siren: '732829007',
  vat: 'FR44732829007',
  rcs: 'RCS Paris 732 829 007',
  legalForm: 'SAS au capital de 10 000 €',
  lateRate: 'trois fois le taux d’intérêt légal',
};

/** An invoice of the firm with one line, and a credit note on it, as the remittances and `app.issue_credit_note` write them. */
const documents = async () => {
  const [creditor] = await rows<{ id: string }>(
    "INSERT INTO creditors (name, legal_name, address, postal_code, city, siren) VALUES ('Imprimerie Facture', 'Imprimerie Facture SAS', '3 quai Rambaud', '69002', 'Lyon', $1) RETURNING id",
    [String(401_990_000 + number)],
  );
  const invoice = randomUUID();
  const credit = randomUUID();
  const year = new Date().getFullYear();
  await rows(
    `INSERT INTO billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, created_by)
     VALUES ($1, 'INVOICE', $2, $3, '2026-11-15', 17000, 3400, 20400, $4)`,
    [invoice, `FA-${year}-${(number += 1)}`, creditor!.id, test.s.director],
  );
  await rows("INSERT INTO billing_lines (document_id, label, net_cents, vat_cents, gross_cents) VALUES ($1, 'Honoraires de recouvrement', 17000, 3400, 20400)", [
    invoice,
  ]);
  await rows(
    `INSERT INTO billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, corrected_id, reason, scope, follow_up, snapshot, created_by)
     VALUES ($1, 'CREDIT_NOTE', $2, $3, '2026-11-20', 1000, 200, 1200, $4, 'Erreur de taux', 'PARTIAL', 'DEDUCTED', $5, $6)`,
    [
      credit,
      `AV-${year}-${number}`,
      creditor!.id,
      invoice,
      JSON.stringify({ firm: { ...FIRM, name: 'LEGAREC (ancien nom)' }, client: { name: 'Imprimerie Facture', legalName: 'Imprimerie Facture SAS' } }),
      test.s.director,
    ],
  );
  return { invoice, credit, creditor: creditor!.id };
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« PDF » of an invoice or a credit note', () => {
  it('is asked by those who read the billing alone, for a document that exists, and read by whoever asked alone', async () => {
    const { invoice } = await documents();
    expect((await ask('director', randomUUID())).status).toBe(404);
    for (const as of ['officerA', 'developer']) expect((await ask(as, invoice)).status).toBe(403);
    const id = await asked('manager', invoice);
    // Written by the worker: not before.
    expect(await file('manager', id)).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    expect((await file('director', id)).status).toBe(404);
    // Asking again removes the former one: one at most for each colleague.
    await asked('manager', invoice);
    expect((await file('manager', id)).status).toBe(404);
    expect(await rows('SELECT count(*)::int AS count FROM billing_pdfs WHERE requested_by = $1', [test.s.manager])).toEqual([{ count: 1 }]);
  });

  it('waits for the values of the firm, then is a PDF under a neutral name, its download audited', async () => {
    const { invoice, credit } = await documents();
    await setFirm('lateRate', '[TAUX DES PÉNALITÉS]');
    const waiting = await asked('director', invoice);
    await worker.run();
    expect(await file('director', waiting)).toMatchObject({ status: 409, body: { code: 'FIRM_INCOMPLETE' } });
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    for (const [document, name] of [
      [invoice, 'facture-FA-'],
      [credit, 'avoir-AV-'],
    ] as const) {
      const id = await asked('manager', document);
      await worker.run();
      const answer = await file('manager', id);
      expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
      expect(answer.headers.get('content-type')).toBe('application/pdf');
      expect(answer.headers.get('content-disposition')).toMatch(new RegExp(`^attachment; filename="${name}\\d{4}-\\d+\\.pdf"$`, 'u'));
      expect(
        Buffer.from(answer.body as Uint8Array)
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');
      expect(
        await rows("SELECT actor_id, on_behalf_of_id FROM audit_log WHERE action = 'BILLING_PDF_DOWNLOADED' AND entity_id = $1", [document]),
      ).toEqual([{ actor_id: test.s.manager, on_behalf_of_id: test.s.director }]);
    }
  });

  it('cannot be written by the team: the worker alone writes the PDF', async () => {
    const database = new Database(test.database.url('app'));
    const director = { kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] } as const;
    try {
      await expect(database.run(director, (tx) => tx.$executeRaw`UPDATE billing_pdfs SET status = 'READY', pdf = '\\x00'::bytea`)).rejects.toThrow(
        /permission denied/u,
      );
    } finally {
      await database.close();
    }
  });
});

describe('the page of the PDF', () => {
  const print: BillingPrint = {
    id: 'x',
    kind: 'INVOICE',
    number: 'FA-2026-0012',
    issuedOn: '2026-11-15',
    net: 17_000,
    vat: 3_400,
    gross: 20_400,
    reason: null,
    followUp: null,
    snapshot: null,
    client: { name: 'Imprimerie', legalName: 'Imprimerie SAS', address: '3 quai Rambaud', postalCode: '69002', city: 'Lyon', siren: '401999001', vatNumber: null },
    corrected: null,
    settledOn: '2026-11-15',
    coversUntil: '2026-11-14',
    lines: [{ label: 'Honoraires de recouvrement', net: 17_000, vat: 3_400, gross: 20_400 }],
  };

  it('prints an invoice with the mentions of the firm and the rate its lines were taxed at', () => {
    const view = billingView(print, FIRM);
    expect(view.document).toEqual({ title: 'Facture', number: 'FA-2026-0012', issuedOn: '15/11/2026' });
    expect(view.client).toEqual({ legalName: 'Imprimerie SAS', address: ['3 quai Rambaud', '69002 Lyon'], siren: '401 999 001', vatNumber: '' });
    expect(view.totals.vatLabel).toBe('TVA 20 %');
    expect(view.subject).toBe('Commission sur les sommes encaissées pour votre compte jusqu’au 14/11/2026.');
    expect(view.notes).toEqual(['Facture réglée le 15/11/2026 par déduction du reversement.']);
    expect(view.legal[0]).toContain('Pénalités de retard : trois fois le taux d’intérêt légal.');
    expect(view.legal[1]).toBe('LEGAREC, SAS au capital de 10 000 €. RCS Paris 732 829 007');
  });

  it('prints a credit note with the firm and the client kept at its issuance', () => {
    const view = billingView(
      {
        ...print,
        kind: 'CREDIT_NOTE',
        number: 'AV-2026-0003',
        reason: 'Erreur de taux',
        followUp: 'DEDUCTED',
        corrected: { number: 'FA-2026-0012', issuedOn: '2026-11-15' },
        snapshot: { firm: { name: 'LEGAREC (ancien nom)' }, client: { ...print.client, legalName: 'Imprimerie ancienne SAS' } },
      },
      FIRM,
    );
    expect(view.document.title).toBe('Avoir');
    expect(view.firm.name).toBe('LEGAREC (ancien nom)');
    expect(view.client.legalName).toBe('Imprimerie ancienne SAS');
    expect(view.corrected).toEqual({ number: 'FA-2026-0012', issuedOn: '15/11/2026' });
    expect(view.notes).toEqual(['Motif : Erreur de taux', 'Montant déduit de la facture FA-2026-0012.']);
    expect(view.totals.label).toBe('Total de l’avoir TTC');
  });
});
