import { portalReports, statementPdfAsked } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { Database } from '../../platform/database/database';
import { readCreditorNotes, statementView, type RemittancePrint, type StatementPrint } from './statement-pdf';

let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const key = () => ({ 'idempotency-key': randomUUID() });
const period = { from: '2026-01-01', to: '2026-12-31' };
const askPartner = (as: string, body: unknown = period) => test.call('POST', '/partner/portal/statement/pdf', { as, body, headers: key() });
const askStaff = (as: string, creditorId: string, body: object = period) =>
  test.call('POST', '/staff/remittances/statements', { as, body: { creditorId, ...body }, headers: key() });
const partnerFile = (as: string, id: string) => test.call('GET', `/partner/portal/statement/pdfs/${id}/file`, { as });
const staffFile = (as: string, id: string) => test.call('GET', `/staff/remittances/statements/${id}/file`, { as });
const idOf = (answer: { status: number; body: unknown }) => {
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return statementPdfAsked.parse(answer.body).id;
};
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);
const isPdf = (body: unknown) =>
  Buffer.from(body as Uint8Array)
    .subarray(0, 5)
    .toString() === '%PDF-';

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  await setFirm('address', '10 rue de la Paix, 75002 Paris');
  await setFirm('siren', '732829007');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('« Relevé » of a creditor in PDF', () => {
  it('is asked by a creditor for itself alone, read once under the name of its period, its download audited', async () => {
    const id = idOf(await askPartner('partnerA'));
    expect(await rows('SELECT creditor_id FROM statement_pdfs WHERE id = $1', [id])).toEqual([{ creditor_id: test.s.creditorA }]);
    expect(await partnerFile('partnerA', id)).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    // Another creditor knows nothing of it.
    expect((await partnerFile('partnerB', id)).status).toBe(404);
    await worker.run();
    const answer = await partnerFile('partnerA', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="releve-2026-01-01-au-2026-12-31.pdf"');
    expect(isPdf(answer.body)).toBe(true);
    // It names debtors: served once, then gone.
    expect((await partnerFile('partnerA', id)).status).toBe(404);
    expect(await rows("SELECT entity_id FROM audit_log WHERE action = 'STATEMENT_PDF_DOWNLOADED' AND actor_id = $1", [test.s.partnerA])).toEqual([
      { entity_id: test.s.creditorA },
    ]);
  });

  it('takes the notes written for this creditor during the period, never those kept in the team (21/12/2026)', async () => {
    const note = (caseId: string, creditorId: string, detail: string, visible: boolean, at: string) =>
      rows(
        "INSERT INTO case_events (case_id, creditor_id, kind, title, detail, actor_kind, actor_label, visible_to_creditor, occurred_at) VALUES ($1, $2, 'CASE_NOTE', 'Note', $3, 'SYSTEM', 'Application', $4, $5)",
        [caseId, creditorId, detail, visible, at],
      );
    const { cases, creditorA, creditorB } = test.s;
    await note(cases.ofA, creditorA, 'Première', true, '2026-11-01T00:30:00+01:00');
    await note(cases.ofA, creditorA, 'Dernière', true, '2026-11-30T23:30:00+01:00');
    await note(cases.ofA, creditorA, 'Interne', false, '2026-11-10T10:00:00+01:00');
    await note(cases.ofA, creditorA, 'Après', true, '2026-12-01T00:30:00+01:00');
    const database = new Database(test.database.url('jobs'));
    try {
      const read = (creditor: string) =>
        database.run({ kind: 'worker', job: 'statement-pdf' }, (tx) => readCreditorNotes(tx, creditor, '2026-11-01', '2026-11-30'));
      expect((await read(creditorA)).map((item) => [item.on, item.text])).toEqual([
        ['2026-11-01', 'Première'],
        ['2026-11-30', 'Dernière'],
      ]);
      expect(await read(creditorB)).toEqual([]);
    } finally {
      await database.close();
    }
  });

  it('refuses a period of more than a year, or upside down', async () => {
    expect((await askPartner('partnerA', { from: '2025-01-01', to: '2026-06-30' })).status).toBe(422);
    expect((await askPartner('partnerA', { from: '2026-02-01', to: '2026-01-01' })).status).toBe(422);
  });

  it('is asked by those who read the billing for any creditor, the Developer included (19/12/2026), never by the others', async () => {
    expect((await askStaff('officerA', test.s.creditorA)).status).toBe(403);
    expect((await askStaff('director', randomUUID())).status).toBe(404);
    const id = idOf(await askStaff('manager', test.s.creditorB));
    // The Developer reads the billing as the Director, in his own name (19/12/2026).
    const developers = idOf(await askStaff('developerAlone', test.s.creditorA));
    expect((await staffFile('director', id)).status).toBe(404);
    await worker.run();
    const answer = await staffFile('manager', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(isPdf(answer.body)).toBe(true);
    expect(
      await rows("SELECT entity_id, on_behalf_of_id FROM audit_log WHERE action = 'STATEMENT_PDF_DOWNLOADED' AND actor_id = $1", [test.s.manager]),
    ).toEqual([{ entity_id: test.s.creditorB, on_behalf_of_id: test.s.director }]);
    expect((await staffFile('manager', developers)).status).toBe(404);
    expect(isPdf((await staffFile('developerAlone', developers)).body)).toBe(true);
    expect(
      await rows("SELECT entity_id, on_behalf_of_id FROM audit_log WHERE action = 'STATEMENT_PDF_DOWNLOADED' AND actor_id = $1", [test.s.developer]),
    ).toEqual([{ entity_id: test.s.creditorA, on_behalf_of_id: null }]);
  });

  it('waits for the values of the firm: none between brackets', async () => {
    await setFirm('siren', '[SIREN]');
    try {
      const id = idOf(await askPartner('partnerB'));
      await worker.run();
      expect(await partnerFile('partnerB', id)).toMatchObject({ status: 409, body: { code: 'FIRM_INCOMPLETE' } });
    } finally {
      await setFirm('siren', '732829007');
    }
  });
});

/** A batch with one remittance for the creditor A: an opening fee of 50 € on one of its cases, nothing else to pay. */
const remittanceOfA = async (caseId: string) => {
  const [batch] = await rows<{ id: string }>(
    "INSERT INTO remittance_batches (covers_until, total_cents, transfers, validated_by, validated_at) VALUES ('2026-11-14', 0, 0, $1, '2026-11-15 10:00+01') RETURNING id",
    [test.s.director],
  );
  const [made] = await rows<{ id: string }>(
    `INSERT INTO remittances (batch_id, creditor_id, state, payments, collected_cents, fee_net_cents, fee_vat_cents, fee_gross_cents, to_pay_cents)
     VALUES ($1, $2, 'READY', 0, 0, 5000, 1000, 6000, 0) RETURNING id`,
    [batch!.id, test.s.creditorA],
  );
  await rows(
    "INSERT INTO remittance_lines (remittance_id, case_id, creditor_id, kind, amount_cents, fee_net_cents, fee_vat_cents) VALUES ($1, $2, $3, 'OPENING_FEE', 0, 5000, 1000)",
    [made!.id, caseId, test.s.creditorA],
  );
  return { batch: batch!.id, remittance: made!.id };
};

describe('« Relevé de reversement » (lot P)', () => {
  const ofRemittance = { from: '2026-10-16', to: '2026-11-15' };

  it('is asked by a creditor for its own remittance only, named after its day, its download audited apart', async () => {
    const { remittance } = await remittanceOfA(test.s.cases.ofA);
    // Another creditor cannot name it: the same answer as a remittance that does not exist.
    expect((await askPartner('partnerB', { ...ofRemittance, remittanceId: remittance })).status).toBe(404);
    expect((await askPartner('partnerA', { ...ofRemittance, remittanceId: randomUUID() })).status).toBe(404);
    expect((await askPartner('partnerA', { ...ofRemittance, remittanceId: 'r1' })).status).toBe(404);
    const id = idOf(await askPartner('partnerA', { ...ofRemittance, remittanceId: remittance }));
    expect(await rows('SELECT remittance_id FROM statement_pdfs WHERE id = $1', [id])).toEqual([{ remittance_id: remittance }]);
    await worker.run();
    const answer = await partnerFile('partnerA', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="releve-reversement-2026-11-15.pdf"');
    expect(isPdf(answer.body)).toBe(true);
    expect(await rows("SELECT entity_id FROM audit_log WHERE action = 'REMITTANCE_STATEMENT_DOWNLOADED' AND actor_id = $1", [test.s.partnerA])).toEqual([
      { entity_id: test.s.creditorA },
    ]);
  });

  it('is asked by the team with the batch of the row, for the creditor of that row only', async () => {
    const { batch } = await remittanceOfA(test.s.cases.unassigned);
    expect((await askStaff('officerA', test.s.creditorA, { ...ofRemittance, batchId: batch })).status).toBe(403);
    // No remittance of the creditor B in that batch.
    expect((await askStaff('director', test.s.creditorB, { ...ofRemittance, batchId: batch })).status).toBe(404);
    const id = idOf(await askStaff('director', test.s.creditorA, { ...ofRemittance, batchId: batch }));
    await worker.run();
    const answer = await staffFile('director', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="releve-reversement-2026-11-15.pdf"');
    expect(
      await rows("SELECT count(*)::int AS n FROM audit_log WHERE action = 'REMITTANCE_STATEMENT_DOWNLOADED' AND actor_id = $1", [test.s.director]),
    ).toEqual([{ n: 1 }]);
  });
});

describe('« Rapports mensuels » of the portal (lot P)', () => {
  it('lists twelve months without a mandate, and only since the first one, from its reporting day, for the creditor alone', async () => {
    const before = portalReports.parse((await test.call('GET', '/partner/portal/reports', { as: 'partnerB' })).body);
    expect(before.day).toBeNull();
    expect(before.items).toHaveLength(12);
    expect(before.items.every((item) => item.available)).toBe(true);
    await rows(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, discount_max_bp,
         litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, current_date - 40, 800, 1200, 0, 6, 500, true, 'ECB_PLUS_TEN', true, 7, 'BUSINESS')`,
      [test.s.creditorB],
    );
    const after = portalReports.parse((await test.call('GET', '/partner/portal/reports', { as: 'partnerB' })).body);
    expect(after.day).toBe(7);
    expect(after.items.length).toBeGreaterThanOrEqual(1);
    expect(after.items.length).toBeLessThanOrEqual(2);
    expect(after.items.every((item) => item.availableOn.endsWith('-07'))).toBe(true);
    // Another creditor reads nothing of that mandate.
    expect(portalReports.parse((await test.call('GET', '/partner/portal/reports', { as: 'partnerA' })).body).day).toBeNull();
    for (const as of ['director', 'officerA']) expect((await test.call('GET', '/partner/portal/reports', { as })).status).toBeGreaterThanOrEqual(401);
  });

  it('names the statement of a whole month after the month, in PDF and in CSV', async () => {
    const id = idOf(await askPartner('partnerA', { from: '2026-11-01', to: '2026-11-30' }));
    await worker.run();
    const answer = await partnerFile('partnerA', id);
    expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="rapport-mensuel-2026-11.pdf"');
    const csv = await test.call('GET', '/partner/portal/statement?from=2026-11-01&to=2026-11-30', { as: 'partnerA' });
    expect(csv.headers.get('content-disposition')).toBe('attachment; filename="rapport-mensuel-2026-11.csv"');
    expect(Buffer.from(csv.body as Uint8Array).toString('utf8')).toContain('Rapport mensuel – novembre 2026');
  });
});

describe('the page of the statement', () => {
  const print: StatementPrint = {
    creditor: { name: 'Delta', legalName: 'Matériaux Delta SAS' },
    from: '2026-11-01',
    to: '2026-11-30',
    cases: [
      {
        reference: 'LGR-2026-00001',
        externalReference: 'F-1',
        debtor: 'Boulangerie Rivaud',
        status: 'PLAN',
        openedOn: '2026-10-02',
        confided: 100_000,
        recovered: 40_000,
      },
      { reference: 'LGR-2026-00002', externalReference: null, debtor: null, status: 'OVERDUE', openedOn: '2026-11-03', confided: 50_000, recovered: 0 },
    ],
    payments: [
      {
        on: '2026-11-04',
        reference: 'LGR-2026-00001',
        externalReference: 'F-1',
        debtor: 'Boulangerie Rivaud',
        method: 'CHEQUE',
        amount: 40_000,
        bounced: false,
      },
      {
        on: '2026-11-05',
        reference: 'LGR-2026-00001',
        externalReference: 'F-1',
        debtor: 'Boulangerie Rivaud',
        method: 'TRANSFER',
        amount: 10_000,
        bounced: true,
      },
    ],
    remittances: [{ on: '2026-11-15', count: 1, collected: 40_000, fee: 3_840, net: 36_160 }],
  };

  it('says the period, the totals, and never the name of an anonymized debtor', () => {
    const view = statementView(print, { name: 'LEGAREC', address: 'Paris', phone: '01 87 88 02 98', siren: '732829007' }, '2026-12-05');
    expect(view.period).toEqual({ from: '01/11/2026', to: '30/11/2026' });
    expect(view.firm.siren).toBe('732 829 007');
    expect(view.cases.map((item) => [item.debtor, item.status])).toEqual([
      ['Boulangerie Rivaud', 'Échéancier'],
      ['Débiteur anonymisé', 'En relance'],
    ]);
    expect(view.payments.map((item) => [item.method, item.state])).toEqual([
      ['Chèque', 'Reçu'],
      ['Virement', 'Impayé'],
    ]);
    // A cheque come back unpaid counts for nothing.
    expect(view.totals.received.replace(/\s/gu, ' ')).toBe('400.00 €');
    expect(view.totals.remitted.replace(/\s/gu, ' ')).toBe('361.60 €');
  });

  it('prints the lines of a remittance first: each payment with its commission, the opening fees, the credit notes given back', () => {
    const remittance: RemittancePrint = {
      on: '2026-11-15',
      paid: true,
      invoice: 'FA-2026-0007',
      payments: 1,
      collected: 40_000,
      feeNet: 8_200,
      feeVat: 1_640,
      feeGross: 9_840,
      credits: 1_200,
      clawbacks: 50_000,
      net: 31_360,
      lines: [
        {
          kind: 'OPENING_FEE',
          on: null,
          reference: 'LGR-2026-00002',
          externalReference: null,
          debtor: null,
          method: null,
          amount: 0,
          feeNet: 5_000,
          feeVat: 1_000,
        },
        {
          kind: 'PAYMENT',
          on: '2026-11-04',
          reference: 'LGR-2026-00001',
          externalReference: 'F-1',
          debtor: 'Boulangerie Rivaud',
          method: 'CHEQUE',
          amount: 40_000,
          feeNet: 3_200,
          feeVat: 640,
        },
      ],
    };
    const view = statementView(print, { name: 'LEGAREC', address: 'Paris', phone: '01 87 88 02 98', siren: '732829007' }, '2026-12-05', remittance);
    expect(view.remittance).toMatchObject({ on: '15/11/2026', state: 'Versé le 15/11/2026', invoice: 'FA-2026-0007' });
    expect(view.remittance!.lines.map((item) => [item.nature, item.debtor, item.amount])).toEqual([
      ['Frais d’ouverture', 'Débiteur anonymisé', ''],
      ['Encaissement · Chèque', 'Boulangerie Rivaud', expect.stringContaining('400.00')],
    ]);
    expect(view.remittance!.credits.replace(/\s/gu, ' ')).toBe('12.00 €');
    expect(view.remittance!.clawbacks.replace(/\s/gu, ' ')).toBe('500.00 €');
    expect(statementView(print, { name: 'L', address: 'P', phone: '0', siren: '732829007' }, '2026-12-05')).toMatchObject({
      remittance: null,
      // November 2026, whole: the monthly report.
      report: 'Rapport mensuel – novembre 2026',
    });
    expect(view.report).toBeNull();
  });
});
