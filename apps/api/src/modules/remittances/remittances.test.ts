import { firmGroups, portalPayouts, remittanceBatch, remittanceClawbacks, remittanceDraft, remittanceLines } from '@legarec/contracts';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { nextPayoutDay } from '../partners/payouts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let worker: MailWorker;
let reference = 60_000;
let chequeNumber = 3_000_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const draft = async () => remittanceDraft.parse((await call('director', 'GET', '/remittances/draft')).body);

/** A creditor at 8 %, with an opening fee of 50 €, and a confirmed account unless said otherwise. */
const creditorWith = async (name: string, account = true) => {
  const [creditor] = await rows<{ id: string }>('INSERT INTO creditors (name) VALUES ($1) RETURNING id', [name]);
  const [mandate] = await rows<{ id: string }>(
    `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, discount_max_bp,
       litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
     VALUES ($1, '2026-01-01', 800, 1200, 5000, 6, 500, true, 'ECB_PLUS_TEN', true, 5, 'BUSINESS') RETURNING id`,
    [creditor!.id],
  );
  if (account)
    await rows(
      `INSERT INTO creditor_bank_accounts (creditor_id, holder, iban_cipher, iban_masked, bic, confirmed_by, confirmed_at, confirmed_with, created_by)
       VALUES ($1, $2, '\\x00', 'FR76 •••• •••• 1234', 'BNPAFRPP', $3, now(), 'Mme Comptable', $3)`,
      [creditor!.id, name, test.s.manager],
    );
  return { creditor: creditor!.id, mandate: mandate!.id };
};
/** A case paid by cheques, cashed yesterday. */
const paidCase = async ({ creditor, mandate }: { creditor: string; mandate: string }, amounts: number[], status = 'OVERDUE') => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', 'Débiteur', $1) RETURNING id", [
    String(300_000_000 + reference),
  ]);
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, mandate_id, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [`LGR-2026-${(reference += 1)}`, creditor, debtor!.id, test.s.officerA, mandate, status],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-06-01', '2026-07-01', $3, $3)",
    [made!.id, creditor, amounts.reduce((sum, amount) => sum + amount, 0)],
  );
  for (const amount of amounts) {
    const body = { method: 'CHEQUE', amount, chequeNumber: String((chequeNumber += 1)), bank: 'Banque Rhône', receivedOn: '2026-11-02', depositedOn: null };
    expect((await call('officerA', 'POST', `/cases/${made!.id}/payments`, body)).status).toBe(204);
  }
  for (const { id, version } of await rows<{ id: string; version: number }>('SELECT id, version FROM payments WHERE case_id = $1', [made!.id]))
    expect((await call('officerA', 'PUT', `/cases/${made!.id}/payments/${id}`, { status: 'CASHED', version })).status).toBe(204);
  await rows("UPDATE payments SET settled_at = now() - interval '1 day' WHERE case_id = $1", [made!.id]);
  return made!.id;
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('a batch of remittances', () => {
  it('retains the commission with its tax and the opening fee once, invoices it, and remits the rest', async () => {
    const delta = await creditorWith('Reversement Delta');
    await paidCase(delta, [100_000, 50_000]);
    const row = (await draft()).rows.find((item) => item.creditorId === delta.creditor)!;
    // 8 % of 1 500 € and 50 € of opening, before tax; 20 % of tax.
    expect(row).toMatchObject({ state: 'READY', payments: 2, collected: 150_000, feesNet: 17_000, feesVat: 3_400, feesGross: 20_400, toPay: 129_600 });
    expect(row.account).toBe('FR76 •••• •••• 1234');
  });

  it('computes a large cheque in litigation without overflowing, at the rate of the day it was settled', async () => {
    const large = await creditorWith('Grand Delta');
    const id = await paidCase(large, [2_000_000], 'LITIGATION');
    // Settled in litigation: 12 %, even once the case is settled.
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [id]);
    const row = (await draft()).rows.find((item) => item.creditorId === large.creditor)!;
    expect(row).toMatchObject({ collected: 2_000_000, feesNet: 245_000, feesVat: 49_000, toPay: 1_706_000 });
  });

  it('keeps out a creditor without a confirmed account, and one retained with its reason', async () => {
    const without = await creditorWith('Sans Compte', false);
    await paidCase(without, [20_000]);
    const kept = await creditorWith('Retenu Delta');
    await paidCase(kept, [30_000]);
    const shown = await draft();
    expect(shown.rows.find((item) => item.creditorId === without.creditor)?.state).toBe('NO_ACCOUNT');
    const keptRow = shown.rows.find((item) => item.creditorId === kept.creditor)!;
    const ready = shown.rows.filter((item) => item.state === 'READY' && item.creditorId !== kept.creditor);
    const expectedTotal = ready.reduce((sum, item) => sum + item.toPay, 0);
    const validate = (change = 0, until = shown.until) =>
      call('manager', 'POST', '/remittances', {
        until,
        expected: ready.map((item, index) => ({ creditorId: item.creditorId, toPay: item.toPay + (index === 0 ? change : 0), accountId: item.accountId! })),
        retained: [{ creditorId: kept.creditor, reason: 'Mandat en cours de renégociation' }],
      });
    // A batch changed since it was shown is refused, creditor by creditor; and it ends the day before.
    expect((await validate(1)).status).toBe(409);
    expect((await validate(0, '2026-01-01')).status).toBe(409);
    const done = await validate();
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const { id } = done.body as { id: string };
    const batch = remittanceBatch.parse((await call('director', 'GET', `/remittances/${id}`)).body);
    expect(batch).toMatchObject({ status: 'VALIDATED', total: expectedTotal, transfers: ready.length });
    expect(batch.rows.find((item) => item.creditorId === kept.creditor)).toMatchObject({
      state: 'RETAINED',
      reason: 'Mandat en cours de renégociation',
      invoice: null,
    });
    expect(batch.rows.find((item) => item.state === 'READY')?.invoice).toMatch(/^FA-\d{4}-\d{4}$/u);
    // Remitted payments are gone from the next batch; those retained or without account are still there.
    const next = await draft();
    expect(next.rows.map((item) => item.creditorId).sort()).toEqual([without.creditor, kept.creditor].sort());
    expect(next.rows.find((item) => item.creditorId === kept.creditor)?.toPay).toBe(keptRow.toPay);
    // The invoice never changes.
    await expect(rows("UPDATE billing_documents SET net_cents = 0 WHERE number LIKE 'FA-%'")).rejects.toThrow(/append-only/u);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'REMITTANCES_VALIDATED' AND entity_id = $1", [id])).toHaveLength(1);

    const paid = (paidOn: string, total = expectedTotal) => call('director', 'POST', `/remittances/${id}/paid`, { paidOn, expectedTotal: total });
    expect((await paid('2099-01-01')).status).toBe(422);
    expect((await paid(shown.until, expectedTotal + 1)).status).toBe(409);
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    expect((await paid(today)).status).toBe(204);
    expect(remittanceBatch.parse((await call('director', 'GET', `/remittances/${id}`)).body).status).toBe('PAID');
    expect((await paid(today)).status).toBe(409);
  });

  it('shows a creditor its remittances in its space, and the next one, never those of another', async () => {
    const [mandate] = await rows<{ id: string }>(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, opening_fee_cents, plan_months_without_consent, discount_max_bp,
         litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, '2026-01-01', 800, 1200, 0, 6, 500, true, 'ECB_PLUS_TEN', true, 5, 'BUSINESS') RETURNING id`,
      [test.s.creditorA],
    );
    await paidCase({ creditor: test.s.creditorA, mandate: mandate!.id }, [10_000]);
    await rows(
      `INSERT INTO creditor_bank_accounts (creditor_id, holder, iban_cipher, iban_masked, bic, confirmed_by, confirmed_at, confirmed_with, created_by)
       VALUES ($1, 'Alpha', '\\x00', 'FR76 •••• •••• 9999', 'BNPAFRPP', $2, now(), 'M. Alpha', $2)`,
      [test.s.creditorA, test.s.manager],
    );
    const space = (as: string) => test.call('GET', '/partner/portal/payouts', { as }).then((answer) => portalPayouts.parse(answer.body));
    // 8 % of 100 €, with its tax.
    expect((await space('partnerA')).next).toMatchObject({ collected: 10_000, fee: 960, net: 9_040 });
    expect((await space('partnerA')).rateLabel).toMatch(/commission de 8 % HT retenue avec la TVA/u);
    // The rate of its own mandate, for « Commissions » (06/12/2026).
    expect((await space('partnerA')).rate).toBe(8);
    // Once remitted, A reads its remittance; B reads nothing of it, nor the rate of A.
    const shown = await draft();
    const ready = shown.rows.filter((item) => item.state === 'READY');
    const done = await call('director', 'POST', '/remittances', {
      until: shown.until,
      expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
      retained: [],
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await space('partnerA')).items[0]).toMatchObject({ collected: 10_000, fee: 960, net: 9_040 });
    const other = await space('partnerB');
    expect(other.next).toMatchObject({ collected: 0, fee: 0, net: 0 });
    expect(other.items).toEqual([]);
    expect(other.rateLabel).not.toMatch(/8 %/u);
    expect(other.rate).not.toBe(8);
  });

  it('says the next day of transfers as the settings say it', () => {
    expect(nextPayoutDay('Mensuelle, le 15', '2026-11-26')).toBe('2026-12-15');
    expect(nextPayoutDay('Mensuelle, le 15', '2026-11-03')).toBe('2026-11-15');
    expect(nextPayoutDay('Bimensuelle, le 1er et le 15', '2026-11-20')).toBe('2026-12-01');
    expect(nextPayoutDay('Hebdomadaire, le lundi', '2026-11-26')).toBe('2026-11-30');
    expect(nextPayoutDay('Mensuelle, le 15', '2026-12-20')).toBe('2027-01-15');
  });

  it('details the payments behind a row, in the batch to validate and once validated', async () => {
    const detailed = await creditorWith('Détail Delta');
    const id = await paidCase(detailed, [100_000, 50_000]);
    const [{ reference: ref }] = (await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [id])) as [{ reference: string }];
    const lines = async (path: string) => {
      const answer = await call('manager', 'GET', path);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return remittanceLines.parse(answer.body).lines;
    };
    const waiting = await lines(`/remittances/draft/${detailed.creditor}/lines`);
    // Two cheques and the opening fee of their case, once: what the row counts.
    const facts = (list: typeof waiting) => list.map((line) => JSON.stringify([line.kind, line.amount, line.feeNet, line.reference, line.method])).sort();
    expect(facts(waiting)).toEqual(
      [
        ['OPENING_FEE', 0, 5_000, ref, null],
        ['PAYMENT', 100_000, 8_000, ref, 'CHEQUE'],
        ['PAYMENT', 50_000, 4_000, ref, 'CHEQUE'],
      ]
        .map((item) => JSON.stringify(item))
        .sort(),
    );
    // The opening fee first: it has no day.
    expect(waiting[0]!.kind).toBe('OPENING_FEE');
    expect(waiting.find((line) => line.kind === 'PAYMENT')).toMatchObject({ on: '2026-11-02', debtor: 'Débiteur', feeVat: null });
    const row = (await draft()).rows.find((item) => item.creditorId === detailed.creditor)!;
    expect(waiting.reduce((sum, line) => sum + line.amount, 0)).toBe(row.collected);
    expect(waiting.reduce((sum, line) => sum + line.feeNet, 0)).toBe(row.feesNet);
    // As the remittances: never the officer, nor the manager without the delegation.
    expect((await call('officerA', 'GET', `/remittances/draft/${detailed.creditor}/lines`)).status).toBe(403);
    expect((await call('managerAlone', 'GET', `/remittances/draft/${detailed.creditor}/lines`)).status).toBe(403);

    const shown = await draft();
    const ready = shown.rows.filter((item) => item.state === 'READY');
    const done = await call('director', 'POST', '/remittances', {
      until: shown.until,
      expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
      retained: [],
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const batch = (done.body as { id: string }).id;
    // Its invoice keeps the client of the day (question 249), and the firm when none of its values is missing.
    const kept = await rows<{ name: string; snapshot: { firm?: Record<string, string>; client: { name: string; legalName: string } } }>(
      'SELECT c.name, d.snapshot FROM remittances r JOIN billing_documents d ON d.id = r.invoice_id JOIN creditors c ON c.id = r.creditor_id WHERE r.batch_id = $1',
      [batch],
    );
    expect(kept.length).toBeGreaterThan(0);
    for (const { name, snapshot } of kept) {
      expect(snapshot.client).toMatchObject({ name, legalName: name });
      for (const value of Object.values(snapshot.firm ?? {})) expect(value).not.toMatch(PLACEHOLDER);
    }
    const taken = await lines(`/remittances/${batch}/lines/${detailed.creditor}`);
    expect(facts(taken)).toEqual(facts(waiting));
    expect(await lines(`/remittances/draft/${detailed.creditor}/lines`)).toEqual([]);
    // A creditor not in this batch: nothing.
    expect((await call('director', 'GET', `/remittances/${batch}/lines/${test.s.creditorB}`)).status).toBe(404);
    expect((await call('officerA', 'GET', `/remittances/${batch}/lines/${detailed.creditor}`)).status).toBe(403);
  });

  it('tells each account of the space of a creditor paid, once marked paid, with its invoice and no debtor named', async () => {
    const told = await creditorWith('Avis Delta');
    const id = await paidCase(told, [100_000]);
    const [{ reference: ref }] = (await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [id])) as [{ reference: string }];
    const account = (email: string, status: string) =>
      rows(
        "INSERT INTO users (role, status, first_name, last_name, email, creditor_id, disabled_at) VALUES ('CREDITOR', $1::text::user_status, 'Claire', 'Besson', $2, $3, CASE WHEN $1::text = 'DISABLED' THEN now() END)",
        [status, email, told.creditor],
      );
    await account('compta@avis-delta.example', 'ACTIVE');
    await account('ancien@avis-delta.example', 'DISABLED');
    const shown = await draft();
    const ready = shown.rows.filter((item) => item.state === 'READY');
    const done = await call('director', 'POST', '/remittances', {
      until: shown.until,
      expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
      retained: [],
    });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const batch = (done.body as { id: string }).id;
    // Validated only: nothing leaves before the transfers are made.
    expect(await rows("SELECT 1 FROM outbox WHERE name = 'remittance-invoice'")).toHaveLength(0);
    // The receipts of the payments are not this test's: set aside rather than drawn.
    await rows("UPDATE outbox SET done_at = now() WHERE queue = 'pdf' AND done_at IS NULL AND failed_at IS NULL");
    // Nothing between brackets in the message: the values of the firm are given.
    const fields = firmGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'cabinet')!
      .blocks.flatMap((block) => block.fields);
    for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? '')))
      await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
        `firm.cabinet.${field.id}`,
        ({ siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP' } as Record<string, string>)[field.id] ?? 'Valeur du cabinet',
        test.s.director,
      ]);
    const before = worker.simulated.length;
    const total = remittanceBatch.parse((await call('director', 'GET', `/remittances/${batch}`)).body).total;
    const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
    expect((await call('manager', 'POST', `/remittances/${batch}/paid`, { paidOn: today, expectedTotal: total })).status).toBe(204);
    await worker.run();
    const sent = worker.simulated.slice(before).filter((message) => message.to.endsWith('@avis-delta.example'));
    // The active account alone, once.
    expect(sent.map((message) => message.to)).toEqual(['compta@avis-delta.example']);
    const [message] = sent as [(typeof sent)[number]];
    expect(message.subject).toMatch(new RegExp(`^Reversement du ${today.split('-').reverse().join('/')} et facture FA-\\d{4}-\\d{4}$`, 'u'));
    expect(message.html).toContain('Avis Delta');
    expect(message.html).toContain(`${test.config.PARTNER_PORTAL_URL}/reversements`);
    // 1 000 € collected, 80 € and 50 € of opening before tax, 20 % of tax.
    expect(message.html).toMatch(/1\s000\.00\s€/u);
    expect(message.html).toMatch(/156\.00\s€/u);
    expect(message.html).not.toContain(ref);
    expect(message.html).not.toContain('Débiteur');
  });

  it('takes back a cheque unpaid after its remittance from the next one, a negative balance waiting for the batch after', async () => {
    const echo = await creditorWith('Reprise Echo');
    const bounced = await paidCase(echo, [100_000]);
    const validateAll = async () => {
      const shown = await draft();
      const ready = shown.rows.filter((item) => item.state === 'READY');
      const done = await call('director', 'POST', '/remittances', {
        until: shown.until,
        expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
        retained: [],
      });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      return (done.body as { id: string }).id;
    };
    await validateAll();
    const [cheque] = await rows<{ id: string; version: number }>('SELECT id, version FROM payments WHERE case_id = $1', [bounced]);
    // Cashed and remitted, then back from the bank unpaid: declared by the officer of the case.
    const declared = await call('officerA', 'PUT', `/cases/${bounced}/payments/${cheque!.id}`, {
      status: 'BOUNCED',
      reason: 'Provision insuffisante',
      version: cheque!.version,
    });
    expect(declared.status, JSON.stringify(declared.body)).toBe(204);
    // Its receipt no longer stands, and the case says it is taken back.
    const detail = (await call('officerA', 'GET', `/cases/${bounced}`)).body as { payments: { id: string; status: string; receiptId: string | null }[] };
    expect(detail.payments.find((item) => item.id === cheque!.id)).toMatchObject({ status: 'BOUNCED', receiptId: null });
    expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'PAYMENT_BOUNCED'", [bounced])).toEqual([
      { detail: 'Déjà reversé : repris sur le prochain reversement' },
    ]);
    // Listed with the invoice that billed its commission: 8 % of 1 000 €, before tax.
    const listed = remittanceClawbacks
      .parse((await call('manager', 'GET', '/remittances/clawbacks')).body)
      .items.find((item) => item.creditorId === echo.creditor)!;
    expect(listed).toMatchObject({ creditor: 'Reprise Echo', amount: 100_000, feeNet: 8_000, feeVat: 1_600, takenOn: null, cheque: expect.any(String) });
    expect(listed.invoice).toMatch(/^FA-\d{4}-\d{4}$/u);
    // Nothing else to remit: a negative balance, under the threshold, waiting.
    expect((await draft()).rows.find((item) => item.creditorId === echo.creditor)).toMatchObject({
      state: 'BELOW_MINIMUM',
      collected: 0,
      clawbacks: 100_000,
      toPay: 0,
    });
    // Another cheque covers it: 3 000 € less 8 % and its tax, less the 1 000 € taken back.
    await paidCase(echo, [300_000]);
    expect((await draft()).rows.find((item) => item.creditorId === echo.creditor)).toMatchObject({
      state: 'READY',
      collected: 300_000,
      feesGross: 34_800,
      clawbacks: 100_000,
      toPay: 165_200,
    });
    const next = await validateAll();
    expect(
      remittanceBatch.parse((await call('director', 'GET', `/remittances/${next}`)).body).rows.find((item) => item.creditorId === echo.creditor),
    ).toMatchObject({
      clawbacks: 100_000,
      toPay: 165_200,
    });
    // Taken back once: listed as such, and gone from the next batch.
    expect(
      remittanceClawbacks.parse((await call('director', 'GET', '/remittances/clawbacks')).body).items.find((item) => item.creditorId === echo.creditor)
        ?.takenOn,
    ).not.toBeNull();
    expect((await draft()).rows.find((item) => item.creditorId === echo.creditor)).toBeUndefined();
    // The officer reads no reprise.
    expect((await call('officerA', 'GET', '/remittances/clawbacks')).status).toBe(403);
  });

  it('is for the Director and the manager acting for them only', async () => {
    expect((await call('officerA', 'GET', '/remittances/draft')).status).toBe(403);
    expect((await call('managerAlone', 'GET', '/remittances/draft')).status).toBe(403);
  });
});
