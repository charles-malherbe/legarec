import { bankData, commissionData, commissionSwitch, remittanceDraft } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { lastDayOfPreviousMonth, prepareCommissions, syncBank } from './accounting.jobs';

/** Comptabilité (request of the user, 17/12/2026): the commission invoiced apart, and the bank associated with the payments. */
let test: TestApp;
let worker: MailWorker;
let reference = 70_000;
let chequeNumber = 4_000_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A creditor at 8 %, with an opening fee of 50 € and a confirmed account. */
const creditorWith = async (name: string) => {
  const [creditor] = await rows<{ id: string }>('INSERT INTO creditors (name) VALUES ($1) RETURNING id', [name]);
  const [mandate] = await rows<{ id: string }>(
    `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, discount_max_bp,
       litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
     VALUES ($1, '2026-01-01', 800, 1200, 5000, 6, 500, true, 'ECB_PLUS_TEN', true, 5, 'BUSINESS') RETURNING id`,
    [creditor!.id],
  );
  await rows(
    `INSERT INTO creditor_bank_accounts (creditor_id, holder, iban_cipher, iban_masked, bic, confirmed_by, confirmed_at, confirmed_with, created_by)
     VALUES ($1, $2, '\\x00', 'FR76 •••• •••• 1234', 'BNPAFRPP', $3, now(), 'Mme Comptable', $3)`,
    [creditor!.id, name, test.s.manager],
  );
  return { creditor: creditor!.id, mandate: mandate!.id };
};
/** A case of the first claims officer, owing `owed`. */
const caseOf = async ({ creditor, mandate }: { creditor: string; mandate: string }, debtorName: string, owed: number) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', $1, $2) RETURNING id", [
    debtorName,
    String(400_000_000 + reference),
  ]);
  const ref = `LGR-2026-${String((reference += 1)).padStart(5, '0')}`;
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, mandate_id, status) VALUES ($1, $2, $3, $4, $5, 'OVERDUE') RETURNING id",
    [ref, creditor, debtor!.id, test.s.officerA, mandate],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-06-01', '2026-07-01', $3, $3)",
    [made!.id, creditor, owed],
  );
  return { id: made!.id, reference: ref };
};
/** A cheque cashed, final on `settled` (a day). */
const cashed = async (caseId: string, amount: number, settled: string) => {
  const body = { method: 'CHEQUE', amount, chequeNumber: String((chequeNumber += 1)), bank: 'Banque Rhône', receivedOn: '2026-10-01', depositedOn: null };
  expect((await call('officerA', 'POST', `/cases/${caseId}/payments`, body)).status).toBe(204);
  const [payment] = await rows<{ id: string; version: number }>('SELECT id, version FROM payments WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1', [
    caseId,
  ]);
  expect((await call('officerA', 'PUT', `/cases/${caseId}/payments/${payment!.id}`, { status: 'CASHED', version: payment!.version })).status).toBe(204);
  await rows("UPDATE payments SET settled_at = ($2::date + time '12:00') AT TIME ZONE 'Europe/Paris' WHERE id = $1", [payment!.id, settled]);
  return payment!.id;
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the commission invoiced apart from the switch-over', () => {
  // The first day of the last month: what was final before it was withheld by the remittances, what was after is invoiced.
  const switchOn = () => `${lastDayOfPreviousMonth(today()).slice(0, 7)}-01`;
  let creditor: { creditor: string; mandate: string };
  let before: string;
  let after: string;

  it('is chosen by the Director alone, never in the past', async () => {
    expect(commissionSwitch.parse((await call('manager', 'GET', '/accounting/switch')).body)).toMatchObject({ switchOn: null, canChange: false });
    expect((await call('manager', 'PUT', '/accounting/switch', { switchOn: addDays(today(), 3), expected: null })).status).toBe(403);
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: addDays(today(), -1), expected: null })).status).toBe(422);
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: addDays(today(), 3), expected: '2026-01-01' })).status).toBe(409);
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: addDays(today(), 3), expected: null })).status).toBe(204);
    expect(commissionSwitch.parse((await call('director', 'GET', '/accounting/switch')).body)).toMatchObject({
      switchOn: addDays(today(), 3),
      canChange: true,
      invoiced: false,
    });
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: null, expected: addDays(today(), 3) })).status).toBe(204);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'COMMISSION_SWITCH_SET'")).toEqual([{ params: { day: addDays(today(), 3) } }]);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'COMMISSION_SWITCH_CLEARED'")).toHaveLength(1);
  });

  it('withholds the fee of a payment final before it, and only the opening fee after it', async () => {
    // As if it had been chosen at the start of the last month.
    await rows('INSERT INTO commission_switches (switch_on, set_by) VALUES ($1, $2)', [switchOn(), test.s.director]);
    creditor = await creditorWith('Commission Alpha');
    const paid = await caseOf(creditor, 'Durand SARL', 300_000);
    before = await cashed(paid.id, 100_000, addDays(switchOn(), -10));
    after = await cashed(paid.id, 100_000, addDays(switchOn(), 5));
    const row = remittanceDraft.parse((await call('director', 'GET', '/remittances/draft')).body).rows.find((item) => item.creditorId === creditor.creditor)!;
    // 8 % of the first 1 000 € and the opening fee of 50 €: nothing of the second payment.
    expect(row).toMatchObject({ collected: 200_000, feesNet: 13_000, feesVat: 2_600, toPay: 184_400 });
  });

  it('prepares one draft for the creditor with the payments of the last month, once, in the screen with its tax', async () => {
    expect(await prepareCommissions(worker.asWorker)).toBe(1);
    // Run again the next morning: nothing twice.
    expect(await prepareCommissions(worker.asWorker)).toBe(0);
    const data = commissionData.parse((await call('manager', 'GET', '/accounting/commissions')).body);
    const draft = data.drafts.find((item) => item.creditorId === creditor.creditor)!;
    expect(draft).toMatchObject({ coversUntil: lastDayOfPreviousMonth(today()), net: 8_000, vat: 1_600, gross: 9_600, count: 1 });
    expect(draft.lines).toEqual([
      expect.objectContaining({
        kind: 'COMMISSION',
        debtor: 'Durand SARL',
        paidOn: addDays(switchOn(), 5),
        amount: 100_000,
        rateBp: 800,
        commission: 8_000,
        live: true,
      }),
    ]);
    // The officer of the case sees nothing of it.
    expect((await call('officerA', 'GET', '/accounting/commissions')).status).toBe(403);
  });

  it('remits the payment invoiced apart in full, and never lets a payment be withheld and invoiced', async () => {
    const shown = remittanceDraft.parse((await call('director', 'GET', '/remittances/draft')).body);
    const ready = shown.rows.filter((item) => item.state === 'READY');
    const done = await call('director', 'POST', '/remittances', {
      until: shown.until,
      expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
      retained: [],
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(
      await rows("SELECT payment_id, fee_net_cents FROM remittance_lines WHERE kind = 'PAYMENT' AND creditor_id = $1 ORDER BY fee_net_cents", [
        creditor.creditor,
      ]),
    ).toEqual([
      { payment_id: after, fee_net_cents: '0' },
      { payment_id: before, fee_net_cents: '8000' },
    ]);
    // The invoice of the remittance holds what it withheld: no line of honoraires at 0 €.
    const [invoice] = await rows<{ net_cents: string }>(
      'SELECT b.net_cents FROM billing_documents b JOIN remittances r ON r.invoice_id = b.id WHERE r.creditor_id = $1',
      [creditor.creditor],
    );
    expect(invoice?.net_cents).toBe('13000');
    // Whatever writes it, a payment whose fee a remittance withheld never enters a commission.
    const [draft] = await rows<{ id: string }>('SELECT id FROM commission_drafts WHERE creditor_id = $1', [creditor.creditor]);
    await expect(
      rows(
        `INSERT INTO commission_lines (draft_id, case_id, creditor_id, payment_id, kind, paid_on, amount_cents, rate_bp, commission_cents)
         SELECT $1, case_id, creditor_id, id, 'COMMISSION', current_date, amount_cents, 800, 8000 FROM payments WHERE id = $2`,
        [draft!.id, before],
      ),
    ).rejects.toThrow(/fee already withheld/u);
  });

  it('keeps the switch-over once a commission exists, and moves it where no payment would change regime', async () => {
    const state = commissionSwitch.parse((await call('director', 'GET', '/accounting/switch')).body);
    expect(state).toMatchObject({ switchOn: switchOn(), invoiced: true, earliest: addDays(switchOn(), -9), latest: addDays(switchOn(), 5) });
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: null, expected: switchOn() })).status).toBe(409);
    // A day after the payment already in the commission: it would then have been withheld too.
    expect((await call('director', 'PUT', '/accounting/switch', { switchOn: addDays(today(), 2), expected: switchOn() })).status).toBe(409);
  });

  it('issues the draft in the series of the invoices, as confirmed, due in 30 days', async () => {
    const draft = commissionData
      .parse((await call('director', 'GET', '/accounting/commissions')).body)
      .drafts.find((item) => item.creditorId === creditor.creditor)!;
    await rows(
      `INSERT INTO settings (key, value, updated_by) SELECT k, to_jsonb(v), $1 FROM (VALUES ('firm.cabinet.address', '10 rue de la Paix, 75002 Paris'),
         ('firm.cabinet.siren', '732829007'), ('firm.cabinet.vat', 'FR44732829007'), ('firm.cabinet.rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007')) AS x (k, v)
       ON CONFLICT (key) DO NOTHING`,
      [test.s.director],
    );
    expect((await call('manager', 'POST', `/accounting/commissions/${draft.id}/issue`, { expectedGross: draft.gross + 1, expectedLines: 1 })).status).toBe(409);
    const issued = await call('manager', 'POST', `/accounting/commissions/${draft.id}/issue`, { expectedGross: draft.gross, expectedLines: 1 });
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const { id, number } = issued.body as { id: string; number: string };
    expect(number).toMatch(/^FA-\d{4}-\d{4}$/u);
    const [invoice] = await rows<{ net_cents: string; vat_cents: string; gross_cents: string; days: number; on_behalf_of_id: string }>(
      'SELECT net_cents, vat_cents, gross_cents, due_on - issued_on AS days, on_behalf_of_id FROM billing_documents WHERE id = $1',
      [id],
    );
    expect(invoice).toEqual({ net_cents: '8000', vat_cents: '1600', gross_cents: '9600', days: 30, on_behalf_of_id: test.s.director });
    const lines = await rows<{ label: string }>('SELECT label FROM billing_lines WHERE document_id = $1', [id]);
    expect(lines).toHaveLength(1);
    // The reference stands for the case: never the name of the debtor on the invoice.
    expect(lines[0]!.label).toContain('LGR-2026-');
    expect(lines[0]!.label).not.toContain('Durand');
    // In Facturation as any other invoice; issued once.
    expect(JSON.stringify((await call('director', 'GET', '/billing')).body)).toContain(number);
    expect((await call('manager', 'POST', `/accounting/commissions/${draft.id}/issue`, { expectedGross: draft.gross, expectedLines: 1 })).status).toBe(409);
    const after = commissionData.parse((await call('director', 'GET', '/accounting/commissions')).body);
    expect(after.drafts.find((item) => item.id === draft.id)).toBeUndefined();
    expect(after.issued[0]).toMatchObject({ number, gross: 9_600, lines: 1 });
    expect(await rows("SELECT params FROM audit_log WHERE action = 'COMMISSION_INVOICE_ISSUED'")).toEqual([{ params: { count: 1 } }]);
  });

  it('takes the commission back in the next draft when its cheque bounces after the invoice', async () => {
    const [payment] = await rows<{ case_id: string; version: number }>('SELECT case_id, version FROM payments WHERE id = $1', [after]);
    const bounced = await call('officerA', 'PUT', `/cases/${payment!.case_id}/payments/${after}`, {
      status: 'BOUNCED',
      version: payment!.version,
      reason: 'Sans provision',
    });
    expect(bounced.status, JSON.stringify(bounced.body)).toBe(204);
    expect(await prepareCommissions(worker.asWorker)).toBe(1);
    const draft = commissionData
      .parse((await call('director', 'GET', '/accounting/commissions')).body)
      .drafts.find((item) => item.creditorId === creditor.creditor)!;
    expect(draft.lines).toEqual([expect.objectContaining({ kind: 'CLAWBACK', commission: -8_000, live: true })]);
    // Nothing to invoice: a reprise alone is never issued.
    expect((await call('director', 'POST', `/accounting/commissions/${draft.id}/issue`, { expectedGross: 1, expectedLines: 1 })).status).toBe(409);
  });
});

/** A statement in OFX, without the number of an account. */
const ofx = (lines: { id: string; amount: string; name: string; memo: string }[]) =>
  new TextEncoder().encode(
    `OFXHEADER:100\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKTRANLIST>\n${lines
      .map(
        (line) =>
          `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${today().replaceAll('-', '')}<TRNAMT>${line.amount}<FITID>${line.id}<NAME>${line.name}<MEMO>${line.memo}\n</STMTTRN>`,
      )
      .join('\n')}\n</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`,
  );
const upload = (as: string, bytes: Uint8Array) =>
  test.call('POST', '/staff/accounting/bank/imports', {
    as,
    file: bytes,
    headers: { 'idempotency-key': randomUUID(), 'content-type': 'application/octet-stream' },
  });
const bank = async (as = 'manager') => bankData.parse((await call(as, 'GET', '/accounting/bank')).body);
const line = async (fingerprint: string) =>
  (
    await rows<{ id: string; version: number; status: string; payment_id: string | null }>(
      'SELECT id, version, status, payment_id FROM bank_transactions WHERE fingerprint = $1',
      [fingerprint],
    )
  )[0]!;

describe('the dedicated account associated with the payments', () => {
  let announced: { id: string; reference: string };
  let named: { id: string; reference: string };

  it('imports a statement once, whatever the number of imports', async () => {
    const creditor = await creditorWith('Banque Beta');
    announced = await caseOf(creditor, 'Société Annoncée', 200_000);
    named = await caseOf(creditor, 'Martin Bâtiment', 200_000);
    // The debtor announced a transfer: « À rapprocher ».
    const transfer = { method: 'TRANSFER', amount: 45_000, receivedOn: today(), label: 'Virement annoncé', reconciled: false };
    expect((await call('officerA', 'POST', `/cases/${announced.id}/payments`, transfer)).status).toBe(204);
    const statement = ofx([
      { id: 'T1', amount: '450.00', name: 'SOC ANNONCEE', memo: `Reglement ${announced.reference}` },
      { id: 'T2', amount: '120.00', name: 'MARTIN BATIMENT', memo: 'Facture juin' },
      { id: 'T3', amount: '75.00', name: 'INCONNU', memo: 'Remboursement' },
      { id: 'T4', amount: '-30.00', name: 'BANQUE', memo: 'Frais de tenue de compte' },
    ]);
    expect((await upload('officerA', statement)).status).toBe(403);
    expect((await upload('manager', statement)).body).toEqual({ added: 4, duplicates: 0 });
    expect((await upload('developer', statement)).body).toEqual({ added: 0, duplicates: 4 });
    expect((await upload('manager', new TextEncoder().encode('date;montant'))).status).toBe(422);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'BANK_STATEMENT_IMPORTED' ORDER BY params->>'count' DESC")).toEqual([
      { params: { count: 4 } },
      { params: { count: 0 } },
    ]);
  });

  it('associates by itself a credit naming one case with its transfer awaited, ten minutes later, as « Rapprocher »', async () => {
    expect(await syncBank(worker.accounting)).toEqual({ added: 0, matched: 1, applied: 0 });
    const sure = (await bank()).transactions.find((item) => item.text.includes(announced.reference))!;
    expect(sure).toMatchObject({ status: 'PENDING', match: { caseId: announced.id, kind: 'AUTO', mode: 'RECONCILE', canAct: true } });
    // Applied once its ten minutes are over: the payment is final, its receipt follows, as by a click.
    await rows("UPDATE bank_transactions SET apply_after = now() - interval '1 second' WHERE id = $1", [sure.id]);
    expect(await syncBank(worker.accounting)).toEqual({ added: 0, matched: 0, applied: 1 });
    const [payment] = await rows<{ status: string; settled_at: Date | null }>(
      "SELECT status, settled_at FROM payments WHERE case_id = $1 AND method = 'TRANSFER'",
      [announced.id],
    );
    expect(payment).toMatchObject({ status: 'RECONCILED', settled_at: expect.any(Date) });
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'PAYMENT_SETTLED'", [announced.id])).toHaveLength(1);
    expect((await line('F:-:fitid:T1')).status).toBe('MATCHED');
  });

  it('proposes the likely cases of the others, with their reasons, and none for a stranger', async () => {
    const data = await bank();
    const near = data.transactions.find((item) => item.counterparty === 'MARTIN BATIMENT')!;
    expect(near.proposals[0]).toMatchObject({ caseId: named.id, reasons: ['NAME'], mode: 'RECORD', canAct: true });
    expect(data.transactions.find((item) => item.counterparty === 'INCONNU')!.proposals).toEqual([]);
    // Nothing of the account for a claims officer.
    expect((await call('officerA', 'GET', '/accounting/bank')).status).toBe(403);
  });

  it('records the credit a colleague associates, a minute later, in their name, through the payments of the case', async () => {
    const credit = await line('F:-:fitid:T2');
    // The Director acts only on their own cases: this one is the officer's.
    expect(
      (
        await call('director', 'POST', `/accounting/bank/transactions/${credit.id}/match`, {
          caseId: named.id,
          mode: 'RECORD',
          expectedAmount: 12_000,
          version: credit.version,
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await call('manager', 'POST', `/accounting/bank/transactions/${credit.id}/match`, {
          caseId: named.id,
          mode: 'RECORD',
          expectedAmount: 12_001,
          version: credit.version,
        })
      ).status,
    ).toBe(409);
    const matched = await call('manager', 'POST', `/accounting/bank/transactions/${credit.id}/match`, {
      caseId: named.id,
      mode: 'RECORD',
      expectedAmount: 12_000,
      version: credit.version,
    });
    expect(matched.status, JSON.stringify(matched.body)).toBe(200);
    await rows("UPDATE outbox SET run_at = now() WHERE name = 'bank-apply'");
    await worker.run();
    const [payment] = await rows<{ id: string; status: string; amount_cents: number; recorded_by: string }>(
      "SELECT id, status, amount_cents, recorded_by FROM payments WHERE case_id = $1 AND method = 'TRANSFER'",
      [named.id],
    );
    expect(payment).toMatchObject({ status: 'RECONCILED', amount_cents: 12_000, recorded_by: test.s.manager });
    expect(await line('F:-:fitid:T2')).toMatchObject({ status: 'MATCHED', payment_id: payment!.id });
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'BANK_CREDIT_MATCHED'")).toHaveLength(1);
  });

  it('cancels an association within its minute: nothing is recorded', async () => {
    const credit = await line('F:-:fitid:T3');
    const matched = await call('manager', 'POST', `/accounting/bank/transactions/${credit.id}/match`, {
      caseId: named.id,
      mode: 'RECORD',
      expectedAmount: 7_500,
      version: credit.version,
    });
    expect(matched.status).toBe(200);
    expect((await call('manager', 'POST', `/accounting/bank/transactions/${credit.id}/undo`, { version: credit.version })).status).toBe(409);
    expect((await call('manager', 'POST', `/accounting/bank/transactions/${credit.id}/undo`, { version: credit.version + 1 })).status).toBe(204);
    await rows("UPDATE outbox SET run_at = now() WHERE name = 'bank-apply'");
    await worker.run();
    expect(await rows('SELECT 1 FROM payments WHERE case_id = $1 AND amount_cents = 7500', [named.id])).toHaveLength(0);
    expect((await line('F:-:fitid:T3')).status).toBe('TO_MATCH');
  });

  it('sets a debit out of the recovery, and back', async () => {
    const debit = await line('F:-:fitid:T4');
    expect((await call('manager', 'POST', `/accounting/bank/transactions/${debit.id}/out-of-scope`, { version: debit.version })).status).toBe(204);
    expect((await line('F:-:fitid:T4')).status).toBe('OUT_OF_SCOPE');
    expect((await call('manager', 'POST', `/accounting/bank/transactions/${debit.id}/restore`, { version: debit.version + 1 })).status).toBe(204);
    expect((await line('F:-:fitid:T4')).status).toBe('TO_MATCH');
  });

  it('connects the account through the simulated provider, reads it, and ends it', async () => {
    await rows(
      "INSERT INTO settings (key, value, updated_by) VALUES ('firm.cabinet.iban', to_jsonb('FR76 3000 6000 0112 3456 7890 189'::text), $1) ON CONFLICT (key) DO NOTHING",
      [test.s.director],
    );
    expect((await call('manager', 'POST', '/accounting/bank/connection', { institution: 'BNP_PARIBAS_BNPAFRPP' })).status).toBe(204);
    expect((await call('manager', 'POST', '/accounting/bank/connection', { institution: 'BNP_PARIBAS_BNPAFRPP' })).status).toBe(409);
    await worker.run();
    expect(await rows("SELECT failure FROM outbox WHERE name = 'bank-connect'")).toEqual([{ failure: null }]);
    expect((await bank()).connection).toMatchObject({
      provider: 'SIMULATED',
      status: 'PENDING',
      link: `${test.config.STAFF_PORTAL_URL}/comptabilite?onglet=banque`,
    });
    worker.bankFeed.lines.push({
      fingerprint: 'GC:s1',
      bookedOn: today(),
      amount: 9_900,
      counterparty: 'Durand',
      text: 'Virement',
      iban: 'FR7610278060000002049670154',
    });
    expect(await syncBank(worker.accounting)).toMatchObject({ added: 1 });
    const data = await bank();
    expect(data.connection).toMatchObject({ status: 'ACTIVE', link: null, consentUntil: addDays(today(), 90) });
    expect(data.transactions.find((item) => item.counterparty === 'Durand')).toMatchObject({ source: 'FEED', amount: 9_900 });
    // Only the digest of the IBAN is kept.
    const [kept] = await rows<{ digest: Buffer }>("SELECT counterparty_digest AS digest FROM bank_transactions WHERE fingerprint = 'GC:s1'");
    expect(kept!.digest).toHaveLength(32);
    // Read again within six hours: nothing asked of the provider.
    expect(await syncBank(worker.accounting)).toMatchObject({ added: 0 });
    expect((await call('manager', 'POST', '/accounting/bank/disconnection', { connectionId: data.connection!.id })).status).toBe(204);
    await syncBank(worker.accounting);
    expect(worker.bankFeed.revoked).toEqual(['simulated-1']);
    expect((await bank()).connection).toMatchObject({ status: 'REVOKED' });
  });
});
