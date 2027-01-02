import { caseDetail, contactHours, csvDay, firmGroups, interestRates, plansData, planSimulation } from '@legarec/contracts';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import type { Actor } from '../../platform/database/actor';
import { Database, type Transaction } from '../../platform/database/database';
import { dayOf, startOfDay } from '../../platform/format';
import { addDays } from './money';
import { installmentStates } from './plans';
import { followPlans } from './plans.jobs';
import { startMailWorker, type MailWorker } from '../../../test/worker';

let test: TestApp;
let creditor: string;
let mandate: string;
const today = dayOf(new Date());
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
let reference = 70_000;
/** A case under a mandate at 10 % with the 40 € indemnity, one invoice per amount, the oldest first. */
const makeCase = async (officer: string | null, amounts: number[], kind: 'COMPANY' | 'INDIVIDUAL' = 'COMPANY', dueOn = addDays(today, -73)) => {
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1, $2, $3) RETURNING id', [
    kind,
    `Débiteur ${reference}`,
    kind === 'INDIVIDUAL' ? null : String(100_000_000 + reference),
  ]);
  reference += 1;
  const [made] = await rows<{ id: string }>(
    'INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, mandate_id, status) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [`LGR-2026-${reference}`, creditor, debtor!.id, officer, mandate, 'OVERDUE'],
  );
  for (const [index, amount] of amounts.entries()) {
    await rows(
      `INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, $4, $5, $6, $6)`,
      [made!.id, creditor, `F-${index + 1}`, addDays(dueOn, index - 30), addDays(dueOn, index), amount],
    );
  }
  return made!.id;
};
/** A value of Paramètres, as the Director saved it. */
const setting = (key: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    key,
    value,
    test.s.director,
  ]);
const detail = async (as: string, id: string) => caseDetail.parse((await call(as, 'GET', `/cases/${id}`)).body);
let chequeNumber = 2_000_000;
const cheque = (amount: number, receivedOn = today) => ({
  method: 'CHEQUE',
  amount,
  chequeNumber: String((chequeNumber += 1)),
  bank: 'Banque Rhône',
  receivedOn,
  depositedOn: null,
});
const pay = async (as: string, id: string, body: unknown, status = 204) => {
  const answer = await call(as, 'POST', `/cases/${id}/payments`, body);
  expect(answer.status, JSON.stringify(answer.body)).toBe(status);
};
const paymentsOf = async (id: string) => rows<{ id: string; status: string }>('SELECT id, status FROM payments WHERE case_id = $1 ORDER BY created_at', [id]);
const versionOf = async (paymentId: string) => (await rows<{ version: number }>('SELECT version FROM payments WHERE id = $1', [paymentId]))[0]!.version;
const set = async (as: string, id: string, paymentId: string, status: string, version?: number) =>
  (await call(as, 'PUT', `/cases/${id}/payments/${paymentId}`, { status, version: version ?? (await versionOf(paymentId)) })).status;
const officer = () => ({ kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] }) as const;
/** As the officer, with their rights in PostgreSQL and nothing of the API. */
const asOfficer = <T>(work: (tx: Transaction) => Promise<T>) => test.app.get(Database).run(officer(), work);

beforeAll(async () => {
  test = await startApp();
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Matériaux Delta') RETURNING id"))[0]!.id;
  mandate = (
    await rows<{ id: string }>(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent,
         interest_mode, contract_rate_bp, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, '2026-01-01', 800, 1200, 6, 500, true, 'CONTRACT', 1000, true, 5, 'BUSINESS') RETURNING id`,
      [creditor],
    )
  )[0]!.id;
});
afterAll(() => test.stop());

describe('a payment', () => {
  it('goes to the interest, then the oldest principal, then the indemnities', async () => {
    const id = await makeCase(test.s.officerA, [100_000, 50_000]);
    const before = await detail('officerA', id);
    // 10 % over 73 and 72 days.
    expect(before.interest).toBe(Math.round((100_000 * 1000 * 73) / 3_650_000) + Math.round((50_000 * 1000 * 72) / 3_650_000));
    expect(before.fees).toBe(8000);
    await pay('officerA', id, cheque(before.interest + 120_000));
    const after = await detail('officerA', id);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ status: 'RECEIVED', allocation: { interest: before.interest, principal: 120_000, fees: 0 } });
    expect(after.principal).toBe(30_000);
    expect(after.interest).toBe(0);
    expect(after.fees).toBe(8000);
    expect(await rows('SELECT number, principal_paid_cents, state FROM case_invoices WHERE case_id = $1 ORDER BY number', [id])).toEqual([
      { number: 'F-1', principal_paid_cents: 100_000, state: 'SETTLED' },
      { number: 'F-2', principal_paid_cents: 20_000, state: 'PARTIAL' },
    ]);
    // In the history, which the creditor reads.
    expect(await rows('SELECT kind, visible_to_creditor FROM case_events WHERE case_id = $1', [id])).toContainEqual({
      kind: 'PAYMENT_RECORDED',
      visible_to_creditor: true,
    });
  });

  it('is taken over an invoice written off: nothing more is owed on it, the rest is, and a bounce never brings it back (21/12/2026)', async () => {
    const id = await makeCase(test.s.officerA, [100_000, 50_000]);
    const interest = (await detail('officerA', id)).interest;
    await pay('officerA', id, cheque(interest + 40_000));
    const [first] = await rows<{ id: string }>("SELECT id FROM case_invoices WHERE case_id = $1 AND number = 'F-1'", [id]);
    expect((await call('officerA', 'PUT', `/cases/${id}/invoices/${first!.id}/state`, { state: 'WRITTEN_OFF' })).status).toBe(204);
    const read = async () =>
      rows('SELECT number, principal_cents, principal_paid_cents, waived_cents, state FROM case_invoices WHERE case_id = $1 ORDER BY number', [id]);
    expect((await read())[0]).toEqual({ number: 'F-1', principal_cents: 40_000, principal_paid_cents: 40_000, waived_cents: 60_000, state: 'WRITTEN_OFF' });
    const after = await detail('officerA', id);
    expect([after.principal, after.fees]).toEqual([50_000, 4000]);
    expect(after.invoices[0]).toMatchObject({ amount: 0, waived: 60_000, figures: { interest: 0, fees: 0, left: 0 } });
    // The cheque comes back unpaid: what it had paid is set aside with the rest.
    const [cheque1] = await paymentsOf(id);
    expect(
      (
        await call('officerA', 'PUT', `/cases/${id}/payments/${cheque1!.id}`, {
          status: 'BOUNCED',
          reason: 'Sans provision',
          version: await versionOf(cheque1!.id),
        })
      ).status,
    ).toBeLessThan(300);
    expect((await read())[0]).toEqual({ number: 'F-1', principal_cents: 0, principal_paid_cents: 0, waived_cents: 100_000, state: 'WRITTEN_OFF' });
    // Everything else paid, indemnity included, then over: the case is not « Réglé », since an invoice was given up.
    const owed = await detail('officerA', id);
    await pay('officerA', id, cheque(owed.totals.left + 1000));
    expect((await detail('officerA', id)).totals.left).toBe(0);
    expect((await rows<{ status: string }>('SELECT status FROM cases WHERE id = $1', [id]))[0]?.status).not.toBe('SETTLED');
    // Given back to processing, it is owed in full again.
    expect((await call('officerA', 'PUT', `/cases/${id}/invoices/${first!.id}/state`, { state: 'IN_PROGRESS' })).status).toBe(204);
    expect((await read())[0]).toEqual({ number: 'F-1', principal_cents: 100_000, principal_paid_cents: 0, waived_cents: 0, state: 'IN_PROGRESS' });
  });

  it('adds up on the case page: principal + interest + fees = total, total − paid = left, by invoice and for the case (17/12/2026)', async () => {
    const id = await makeCase(test.s.officerA, [100_000, 50_000]);
    const before = await detail('officerA', id);
    const interest = before.interest;
    expect(before.totals).toEqual({ principal: 150_000, interest, fees: 8000, total: 158_000 + interest, paid: 0, left: 158_000 + interest });
    // Interest first, then the oldest principal, then a part of the second invoice.
    await pay('officerA', id, cheque(interest + 120_000));
    const after = await detail('officerA', id);
    expect(after.totals).toEqual({ principal: 150_000, interest, fees: 8000, total: 158_000 + interest, paid: interest + 120_000, left: 38_000 });
    // What is left is what the case owes, as the figures above it say.
    expect(after.totals.left).toBe(after.principal + after.interest + after.fees);
    const [first, second] = after.invoices;
    expect(first).toMatchObject({ number: 'F-1', state: 'SETTLED', figures: { principal: 100_000, fees: 4000 } });
    expect(second).toMatchObject({ number: 'F-2', state: 'PARTIAL', figures: { principal: 50_000, paid: 20_000 + second!.figures.interest, fees: 4000 } });
    // The interest paid goes to the invoices oldest first: each one has paid its own.
    expect(first!.figures.paid).toBe(100_000 + first!.figures.interest);
    expect(first!.figures.left).toBe(4000);
    for (const key of ['principal', 'interest', 'fees', 'total', 'paid', 'left'] as const)
      expect(after.invoices.reduce((sum, invoice) => sum + invoice.figures[key], 0)).toBe(after.totals[key]);
    for (const invoice of after.invoices) {
      expect(invoice.figures.total).toBe(invoice.figures.principal + invoice.figures.interest + invoice.figures.fees);
      expect(invoice.figures.left).toBe(invoice.figures.total - invoice.figures.paid);
      expect(invoice.reference).toMatch(/^LGR-[A-HJKMNP-Z2-9]{8}$/u);
    }
  });

  it('never charges an individual interest before the formal notice, nor the 40 €', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    expect(await detail('officerA', id)).toMatchObject({ principal: 100_000, interest: 0, fees: 0 });
  });

  it('a bounced cheque makes everything owed again, exactly, without erasing anything', async () => {
    const id = await makeCase(test.s.officerA, [100_000, 50_000]);
    const before = await detail('officerA', id);
    await pay('officerA', id, cheque(200_000));
    const [payment] = await paymentsOf(id);
    expect(await set('officerA', id, payment!.id, 'BOUNCED')).toBe(204);
    const after = await detail('officerA', id);
    expect({ principal: after.principal, interest: after.interest, fees: after.fees }).toEqual({
      principal: before.principal,
      interest: before.interest,
      fees: before.fees,
    });
    expect(after.payments[0]?.status).toBe('BOUNCED');
    const entries = await rows<{ amount_cents: number }>('SELECT amount_cents FROM payment_allocations WHERE case_id = $1', [id]);
    expect(entries.reduce((sum, entry) => sum + entry.amount_cents, 0)).toBe(0);
    expect(entries.filter((entry) => entry.amount_cents < 0)).toHaveLength(entries.length / 2);
    expect(await rows('SELECT count(*)::int AS n FROM case_invoices WHERE case_id = $1 AND principal_paid_cents = 0 AND state <> $2', [id, 'SETTLED'])).toEqual(
      [{ n: 2 }],
    );
    // Once only.
    expect(await set('officerA', id, payment!.id, 'BOUNCED')).toBe(409);
    await expect(rows('UPDATE payment_allocations SET amount_cents = 1 WHERE case_id = $1', [id])).rejects.toThrow(/append-only/u);
  });

  it('settles the case when nothing is left, and a bounce reopens it', async () => {
    const id = await makeCase(test.s.officerA, [10_000], 'INDIVIDUAL');
    await pay('officerA', id, cheque(10_000));
    expect(await rows('SELECT status, closed_on IS NOT NULL AS closed FROM cases WHERE id = $1', [id])).toEqual([{ status: 'SETTLED', closed: true }]);
    const [payment] = await paymentsOf(id);
    expect(await set('officerA', id, payment!.id, 'BOUNCED')).toBe(204);
    expect(await rows('SELECT status, closed_on FROM cases WHERE id = $1', [id])).toEqual([{ status: 'OVERDUE', closed_on: null }]);
  });

  it('a cashed cheque gets a receipt numbered without any gap', async () => {
    const id = await makeCase(test.s.officerA, [100_000]);
    await pay('officerA', id, cheque(1000));
    await pay('officerA', id, { method: 'TRANSFER', amount: 2000, receivedOn: today, label: 'VIR SEPA BATIPLUS', reconciled: false });
    const [first, second] = await paymentsOf(id);
    expect(await set('officerA', id, first!.id, 'RECONCILED')).toBe(409);
    expect(await set('officerA', id, first!.id, 'CASHED', 2)).toBe(409);
    expect(await set('officerA', id, first!.id, 'CASHED')).toBe(204);
    expect(await set('officerA', id, first!.id, 'CASHED')).toBe(409);
    expect(await set('officerA', id, second!.id, 'CASHED')).toBe(409);
    expect(await set('officerA', id, second!.id, 'RECONCILED')).toBe(204);
    const numbers = (await rows<{ number: string }>('SELECT number FROM receipts WHERE case_id = $1 ORDER BY number', [id])).map((row) => row.number);
    expect(numbers).toHaveLength(2);
    expect(numbers[0]).toMatch(/^Q-\d{4}-\d{5}$/u);
    expect(Number(numbers[1]!.slice(-5)) - Number(numbers[0]!.slice(-5))).toBe(1);
    expect((await detail('officerA', id)).payments.every((payment) => payment.receiptId)).toBe(true);
  });

  it('hides an IBAN typed in the label of a transfer, but from the Director', async () => {
    const id = await makeCase(test.s.director, [100_000]);
    await pay('director', id, {
      method: 'TRANSFER',
      amount: 1000,
      receivedOn: today,
      label: 'VIR FR76 3000 6000 0112 3456 7890 189 BATIPLUS',
      reconciled: true,
    });
    expect((await detail('director', id)).payments[0]?.label).toContain('FR76 3000 6000 0112 3456 7890 189');
    const shown = await rows<{ id: string }>("SELECT id FROM users WHERE role = 'COLLECTION_MANAGER'");
    expect(shown).toHaveLength(1);
    await rows('UPDATE cases SET officer_id = NULL WHERE id = $1', [id]);
    const label = (await detail('manager', id)).payments[0]?.label ?? '';
    expect(label).not.toMatch(/3456|7890/u);
    expect(label).toContain('•••• 0189');
  });

  it('is refused on a day still to come, and to whoever does not act on the case', async () => {
    const id = await makeCase(test.s.officerA, [100_000]);
    await pay('officerA', id, cheque(1000, addDays(today, 1)), 422);
    await pay('officerB', id, cheque(1000), 404);
    await pay('director', id, cheque(1000), 403);
    expect(await paymentsOf(id)).toEqual([]);
  });

  it('two payments typed at the same time are allocated one after the other', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    await Promise.all([pay('officerA', id, cheque(70_000)), pay('officerA', id, cheque(70_000))]);
    expect(await rows('SELECT principal_paid_cents FROM case_invoices WHERE case_id = $1', [id])).toEqual([{ principal_paid_cents: 100_000 }]);
    expect(await rows("SELECT sum(amount_cents)::int AS over FROM payment_allocations WHERE case_id = $1 AND component = 'OVERPAYMENT'", [id])).toEqual([
      { over: 40_000 },
    ]);
  });

  it('an allocation that does not add up is refused by PostgreSQL', async () => {
    const id = await makeCase(test.s.officerA, [100_000]);
    await expect(
      rows(
        `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, received_on, cheque_number, bank, recorded_by)
           VALUES ($1, $2, 'CHEQUE', 1000, 'RECEIVED', $3, '7654321', 'Banque', $4) RETURNING id)
         INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT $1, $2, p.id, 'OVERPAYMENT', 999 FROM p`,
        [id, creditor, today, test.s.officerA],
      ),
    ).rejects.toThrow(/do not add up/u);
  });
});

describe('the money, written straight into PostgreSQL by a colleague', () => {
  it('is never written by hand: payments, allocations, receipts, plans, approvals, installments', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    await pay('officerA', id, cheque(1000));
    const [payment] = await paymentsOf(id);
    for (const statement of [
      (tx: Transaction) => tx.$executeRaw`UPDATE payments SET status = 'CASHED', settled_at = now() WHERE id = ${payment!.id}::uuid`,
      (tx: Transaction) =>
        tx.$executeRaw`INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) VALUES (${id}::uuid, ${creditor}::uuid, ${payment!.id}::uuid, 'OVERPAYMENT', 1)`,
      (tx: Transaction) =>
        tx.$executeRaw`INSERT INTO receipts (case_id, creditor_id, payment_id, number) VALUES (${id}::uuid, ${creditor}::uuid, ${payment!.id}::uuid, 'Q-2026-99999')`,
      (tx: Transaction) =>
        tx.$executeRaw`INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
          VALUES (${id}::uuid, ${creditor}::uuid, 1000, 36, 'TRANSFER', '2027-01-15', 'WAITING_DEBTOR', 60, true, ${test.s.officerA}::uuid)`,
    ]) {
      await expect(asOfficer(statement)).rejects.toThrow(/permission denied/u);
    }
    expect(await paymentsOf(id)).toEqual([{ id: payment!.id, status: 'RECEIVED' }]);
  });

  it('a long plan asked by the function always waits for its approvals, and is never changed by hand', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    const dates = Array.from({ length: 36 }, (_, index) => addDays(today, 30 * (index + 1)));
    const amounts = [...Array.from({ length: 35 }, () => 2800), 2000];
    const plan = await asOfficer(
      (tx) => tx.$queryRaw<{ id: string }[]>`SELECT app.ask_plan(${id}::uuid, 'TRANSFER', 100000, ${amounts}::integer[], ${dates}::date[]) AS id`,
    );
    expect(await rows('SELECT status, owned_by_director, threshold_months FROM payment_plans WHERE id = $1', [plan[0]!.id])).toEqual([
      { status: 'PENDING_MANAGER', owned_by_director: false, threshold_months: 6 },
    ]);
    await expect(asOfficer((tx) => tx.$executeRaw`UPDATE payment_plans SET status = 'ACTIVE' WHERE case_id = ${id}::uuid`)).rejects.toThrow(
      /permission denied/u,
    );
    await expect(
      asOfficer(
        (tx) =>
          tx.$executeRaw`INSERT INTO installments (case_id, creditor_id, plan_id, number, due_on, amount_cents) VALUES (${id}::uuid, ${creditor}::uuid, ${plan[0]!.id}::uuid, 60, '2030-01-15', 1)`,
      ),
    ).rejects.toThrow(/permission denied/u);
    // Amounts that do not add up, or dates out of order.
    await expect(
      asOfficer((tx) => tx.$queryRaw`SELECT app.ask_plan(${id}::uuid, 'TRANSFER', 100000, ${[50_000, 40_000]}::integer[], ${dates.slice(0, 2)}::date[])`),
    ).rejects.toThrow();
  });

  it('refuses an allocation out of order: the principal of the oldest invoice first, then the indemnities', async () => {
    const id = await makeCase(test.s.officerA, [100_000, 50_000]);
    const [newer] = await rows<{ id: string }>("SELECT id FROM case_invoices WHERE case_id = $1 AND number = 'F-2'", [id]);
    const record = (parts: unknown[]) =>
      asOfficer(
        (tx) =>
          tx.$queryRaw`SELECT app.record_payment(${id}::uuid, 'TRANSFER', 1000, ${today}::date, NULL, NULL, NULL, 'VIR', false, ${JSON.stringify(parts)}::jsonb)`,
      );
    await expect(record([{ component: 'PRINCIPAL', invoice: newer!.id, amount: 1000 }])).rejects.toThrow();
    await expect(record([{ component: 'OVERPAYMENT', invoice: null, amount: 1000 }])).rejects.toThrow();
    await expect(record([{ component: 'FEES', invoice: newer!.id, amount: 1000 }])).rejects.toThrow();
    expect(await paymentsOf(id)).toEqual([]);
  });

  it('nothing in the future, nothing for someone else', async () => {
    const id = await makeCase(test.s.officerB, [100_000]);
    await expect(
      asOfficer((tx) => tx.$queryRaw`SELECT app.record_payment(${id}::uuid, 'TRANSFER', 1000, ${today}::date, NULL, NULL, NULL, 'VIR', false, '[]'::jsonb)`),
    ).rejects.toThrow();
    const mine = await makeCase(test.s.officerA, [100_000]);
    await expect(
      asOfficer(
        (tx) =>
          tx.$queryRaw`SELECT app.record_payment(${mine}::uuid, 'TRANSFER', 1000, ${addDays(today, 2)}::date, NULL, NULL, NULL, 'VIR', false, '[{"component":"INTEREST","invoice":null,"amount":1000}]'::jsonb)`,
      ),
    ).rejects.toThrow();
  });
});

describe('the means of payment and who collected it (30/12/2026)', () => {
  const receiptsOf = (id: string) => rows('SELECT 1 FROM receipts WHERE case_id = $1', [id]);
  it.each(['CARD', 'DIRECT_DEBIT', 'CASH', 'UNSPECIFIED'])('records %s at the firm: final at once, with its receipt', async (method) => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL', addDays(today, 5));
    await pay('officerA', id, { method, amount: 20_000, receivedOn: today });
    const [made] = (await detail('officerA', id)).payments;
    expect(made).toMatchObject({ method, status: 'RECONCILED', collectedBy: 'FIRM', label: null });
    expect(await receiptsOf(id)).toHaveLength(1);
  });
  it('records what the creditor collected: the debt goes down, no receipt of the firm, a cheque without its number', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL', addDays(today, 5));
    const before = (await detail('officerA', id)).principal;
    await pay('officerA', id, { method: 'CHEQUE', amount: 30_000, receivedOn: today, chequeNumber: '', bank: '', depositedOn: null, collectedBy: 'CREDITOR' });
    await pay('officerA', id, { method: 'TRANSFER', amount: 10_000, receivedOn: today, reconciled: true, collectedBy: 'CREDITOR' });
    const now = await detail('officerA', id);
    expect(now.payments.map((item) => [item.status, item.collectedBy, item.receiptId])).toEqual([
      ['CASHED', 'CREDITOR', null],
      ['RECONCILED', 'CREDITOR', null],
    ]);
    expect(before - now.principal).toBe(40_000);
    expect(await receiptsOf(id)).toEqual([]);
  });
  it('still asks the firm for the number of its cheque and the label of its transfer, and keeps the label of a cheque', async () => {
    const id = await makeCase(test.s.officerA, [100_000]);
    await pay('officerA', id, { ...cheque(1_000), chequeNumber: '' }, 422);
    await pay('officerA', id, { method: 'TRANSFER', amount: 1_000, receivedOn: today, reconciled: true }, 422);
    await pay('officerA', id, { ...cheque(1_000), label: 'SIRET 512 384 920 00027' });
    expect((await detail('officerA', id)).payments[0]).toMatchObject({ label: 'SIRET 512 384 920 00027', status: 'RECEIVED' });
  });
  it('keeps a plan to a cheque or a transfer, in PostgreSQL too', async () => {
    await expect(rows("UPDATE payment_plans SET method = 'CARD'")).rejects.toThrow(/payment_plans_method/u);
  });
});

describe('interest rates', () => {
  it('typed by the Director or the manager on their behalf, and used for the ECB rate', async () => {
    const put = (as: string, body: object) => call(as, 'PUT', '/interest-rates', { kind: 'ECB', validFrom: '2026-07-01', ...body });
    expect((await put('officerA', { rateBp: 215, expected: null })).status).toBe(403);
    expect((await put('manager', { rateBp: 200, expected: null })).status).toBe(204);
    // Changed since it was shown.
    expect((await put('director', { rateBp: 215, expected: null })).status).toBe(409);
    expect((await put('director', { rateBp: 215, expected: 200 })).status).toBe(204);
    expect((await put('director', { validFrom: '2026-08-01', rateBp: 215, expected: null })).status).toBe(422);
    const listed = interestRates.parse((await call('officerA', 'GET', '/interest-rates')).body);
    expect(listed.items).toContainEqual(expect.objectContaining({ kind: 'ECB', validFrom: '2026-07-01', rateBp: 215 }));
    expect(listed.canEdit).toBe(false);
    expect(await rows("SELECT action FROM audit_log WHERE action = 'ECB_RATE_SAVED'")).toHaveLength(2);
  });

  it('removed by the Director or a delegate on their behalf, from the value shown', async () => {
    const body = { kind: 'LEGAL_INDIVIDUAL', validFrom: '2027-01-01' };
    expect((await call('director', 'PUT', '/interest-rates', { ...body, rateBp: 300, expected: null })).status).toBe(204);
    const remove = (as: string, expected: number) => call(as, 'POST', '/interest-rates/removal', { ...body, expected });
    expect((await remove('officerA', 300)).status).toBe(403);
    // Changed since it was shown; the Developer too, with their administrative delegation (04/12/2026).
    expect((await remove('manager', 250)).status).toBe(409);
    expect((await remove('developer', 250)).status).toBe(409);
    expect((await remove('manager', 300)).status).toBe(204);
    expect(await rows("SELECT 1 FROM interest_rates WHERE kind = 'LEGAL_INDIVIDUAL' AND valid_from = '2027-01-01'")).toHaveLength(0);
    // Already gone.
    expect((await remove('director', 300)).status).toBe(409);
    expect(await rows("SELECT action FROM audit_log WHERE action = 'LEGAL_RATE_REMOVED'")).toHaveLength(1);
  });
});

describe('payment plans', () => {
  const plans = async (as: string) => plansData.parse((await call(as, 'GET', '/payment-plans')).body);

  it('a short plan goes to the debtor, in installments rounded to the euro', async () => {
    const id = await makeCase(test.s.officerA, [100_050], 'INDIVIDUAL');
    const shown = planSimulation.parse((await call('officerA', 'GET', `/payment-plans/simulation/${id}`)).body);
    expect(shown).toMatchObject({ balance: 100_050, ownedByDirector: false });
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 99_000 })).status).toBe(409);
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 100_050 })).status).toBe(200);
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 100_050 })).status).toBe(409);
    const plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    expect(plan).toMatchObject({ state: 'WAITING_DEBTOR', total: 100_050, canAct: true });
    expect(plan.installments.map((row) => row.amount)).toEqual([33_400, 33_400, 33_250]);
    expect(plan.installments[0]?.date.slice(8)).toBe('15');
    expect(plan.installments[0]!.date > today).toBe(true);
    expect((await plans('officerB')).plans.some((item) => item.caseId === id)).toBe(false);
  });

  it('is in default once an installment stays unpaid beyond the tolerance of 8 days, never « late » (17/12/2026)', async () => {
    const id = await makeCase(test.s.officerA, [90_000], 'INDIVIDUAL');
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 90_000 })).status).toBe(200);
    await rows("UPDATE payment_plans SET status = 'ACTIVE' WHERE case_id = $1", [id]);
    expect((await plans('officerA')).plans.find((item) => item.caseId === id)?.state).toBe('ON_TRACK');
    const before = (await plans('officerA')).stats.defaults;
    // Eight days after its date, it is still within the tolerance.
    await rows(
      "UPDATE installments i SET due_on = (now() AT TIME ZONE 'Europe/Paris')::date - 8 FROM payment_plans p WHERE p.id = i.plan_id AND p.case_id = $1 AND i.number = 1",
      [id],
    );
    let plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    expect(plan.installments.map((row) => row.state)).toEqual(['MISSED', 'UPCOMING', 'UPCOMING']);
    expect(plan.state).toBe('ON_TRACK');
    await rows(
      "UPDATE installments i SET due_on = (now() AT TIME ZONE 'Europe/Paris')::date - 9 FROM payment_plans p WHERE p.id = i.plan_id AND p.case_id = $1 AND i.number = 1",
      [id],
    );
    plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    expect(plan.state).toBe('DEFAULT');
    expect((await plans('officerA')).stats.defaults).toBe(before + 1);
    // The tolerance is a setting of the firm.
    await setting('firm.regles.plan-tolerance', '15 jours');
    expect((await plans('officerA')).plans.find((item) => item.caseId === id)?.state).toBe('ON_TRACK');
    expect((await plans('officerA')).days.tolerance).toBe(15);
    await rows("DELETE FROM settings WHERE key = 'firm.regles.plan-tolerance'");
  });

  it('a long plan waits for the manager, who is the only one to decide, then for the creditor', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 8, method: 'CHEQUE', expected: 100_000 })).status).toBe(200);
    expect((await plans('officerA')).requests).toEqual([]);
    const request = (await plans('manager')).requests.find((item) => item.debtor.startsWith('Débiteur'))!;
    expect(request).toMatchObject({ flag: 'Au-delà de 6 mois', version: 1 });
    expect((await call('officerA', 'PUT', `/payment-plans/requests/${request.id}`, { decision: 'APPROVED', version: 1 })).status).toBe(403);
    expect((await call('manager', 'PUT', `/payment-plans/requests/${request.id}`, { decision: 'APPROVED', version: 2 })).status).toBe(409);
    expect((await call('manager', 'PUT', `/payment-plans/requests/${request.id}`, { decision: 'APPROVED', version: 1 })).status).toBe(204);
    expect((await call('manager', 'PUT', `/payment-plans/requests/${request.id}`, { decision: 'REFUSED', version: 2 })).status).toBe(409);
    expect((await plans('officerA')).plans.find((item) => item.caseId === id)?.state).toBe('WAITING_CREDITOR');
    expect(await rows("SELECT kind, plan_id FROM notifications WHERE user_id = $1 AND kind = 'PLAN_DECIDED'", [test.s.officerA])).toEqual([
      { kind: 'PLAN_DECIDED', plan_id: request.id },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'PLAN_APPROVED'")).toEqual([{ params: { months: 8 } }]);
    const told = (await call('officerA', 'GET', '/notifications')).body as { text: string; href: string }[] | { items: { text: string }[] };
    expect(JSON.stringify(told)).toContain('a validé l’échéancier de Débiteur');
  });

  it('a long plan on a case of the Director goes to the creditor at once', async () => {
    const id = await makeCase(test.s.director, [100_000], 'INDIVIDUAL');
    expect((await call('director', 'POST', '/payment-plans', { caseId: id, months: 12, method: 'TRANSFER', expected: 100_000 })).status).toBe(200);
    expect(await rows('SELECT status, owned_by_director FROM payment_plans WHERE case_id = $1', [id])).toEqual([
      { status: 'WAITING_CREDITOR', owned_by_director: true },
    ]);
    expect(await rows('SELECT step FROM plan_approvals p JOIN payment_plans x ON x.id = p.plan_id WHERE x.case_id = $1 ORDER BY step', [id])).toEqual([
      { step: 'CREDITOR' },
      { step: 'DEBTOR' },
    ]);
  });

  it('nobody else simulates nor asks on a case they do not act on', async () => {
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    expect((await call('officerB', 'GET', `/payment-plans/simulation/${id}`)).status).toBe(404);
    expect((await call('director', 'GET', `/payment-plans/simulation/${id}`)).status).toBe(403);
    expect((await call('officerB', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 100_000 })).status).toBe(404);
  });
});

// After the plans above: what they count of the plans and of the audit is theirs.
describe('the Developer, in his own name (19/12/2026)', () => {
  const plans = async (as: string) => plansData.parse((await call(as, 'GET', '/payment-plans')).body);
  /** The Developer with his rights in PostgreSQL and nothing of the API. */
  const asDeveloper = <T>(work: (tx: Transaction) => Promise<T>) => {
    const actor: Actor = { kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: [] };
    return test.app.get(Database).run(actor, work);
  };
  /** His name alone, on each line of the history and of the audit of the case. */
  const forDirector = (kinds: string[], key: 'kind' | 'action') => kinds.map((kind) => ({ [key]: kind, actor_id: test.s.developer, on_behalf_of_id: null }));

  it('records payments and changes them on a case of an officer and of the manager', async () => {
    for (const [officer, reader] of [
      [test.s.officerA, 'officerA'],
      [test.s.manager, 'manager'],
    ] as const) {
      const id = await makeCase(officer, [100_000], 'INDIVIDUAL');
      await pay('developer', id, cheque(30_000));
      await pay('developer', id, cheque(20_000));
      // Reconciled at once: its receipt is numbered at once.
      await pay('developer', id, { method: 'TRANSFER', amount: 10_000, receivedOn: today, label: 'VIR DEVELOPPEUR', reconciled: true });
      const [cashed, bounced] = await paymentsOf(id);
      expect(await set('developer', id, cashed!.id, 'CASHED')).toBe(204);
      expect(await set('developer', id, bounced!.id, 'BOUNCED')).toBe(204);
      expect(await rows('SELECT status, recorded_by, on_behalf_of_id FROM payments WHERE case_id = $1 ORDER BY created_at', [id])).toEqual(
        ['CASHED', 'BOUNCED', 'RECONCILED'].map((status) => ({ status, recorded_by: test.s.developer, on_behalf_of_id: null })),
      );
      expect(await rows('SELECT count(*)::int AS n FROM receipts WHERE case_id = $1', [id])).toEqual([{ n: 2 }]);
      const done = ['PAYMENT_RECORDED', 'PAYMENT_RECORDED', 'PAYMENT_RECORDED', 'PAYMENT_SETTLED', 'PAYMENT_BOUNCED'];
      expect(await rows('SELECT kind, actor_id, on_behalf_of_id FROM case_events WHERE case_id = $1 ORDER BY occurred_at, id', [id])).toEqual(
        forDirector(done, 'kind'),
      );
      expect(await rows('SELECT action, actor_id, on_behalf_of_id FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, id', [id])).toEqual(
        forDirector(done, 'action'),
      );
      // The history of the case shows his name alone.
      const { history } = await detail(reader, id);
      expect(history.map((entry) => [entry.title, entry.actor, entry.onBehalfOf])).toEqual(
        expect.arrayContaining([
          ['Paiement enregistré', 'Devon Test', null],
          ['Paiement définitif, quittance générée', 'Devon Test', null],
          ['Chèque impayé', 'Devon Test', null],
        ]),
      );
    }
  });

  it('asks for a plan on a case of an officer and of the manager; the manager validates a long one', async () => {
    for (const officer of [test.s.officerA, test.s.manager]) {
      const id = await makeCase(officer, [90_000], 'INDIVIDUAL');
      expect(planSimulation.parse((await call('developer', 'GET', `/payment-plans/simulation/${id}`)).body)).toMatchObject({
        balance: 90_000,
        ownedByDirector: false,
      });
      expect((await call('developer', 'POST', '/payment-plans', { caseId: id, months: 3, method: 'TRANSFER', expected: 90_000 })).status).toBe(200);
      expect(await rows('SELECT status, requested_by, on_behalf_of_id FROM payment_plans WHERE case_id = $1', [id])).toEqual([
        { status: 'WAITING_DEBTOR', requested_by: test.s.developer, on_behalf_of_id: null },
      ]);
      expect(await rows('SELECT amount_cents FROM installments WHERE case_id = $1 ORDER BY number', [id])).toEqual(
        [30_000, 30_000, 30_000].map((amount) => ({ amount_cents: amount })),
      );
      expect(await rows("SELECT kind, actor_id, on_behalf_of_id FROM case_events WHERE case_id = $1 AND kind = 'PLAN_ASKED'", [id])).toEqual(
        forDirector(['PLAN_ASKED'], 'kind'),
      );
      expect(await rows("SELECT action, actor_id, on_behalf_of_id FROM audit_log WHERE entity_id = $1 AND action = 'PLAN_ASKED'", [id])).toEqual(
        forDirector(['PLAN_ASKED'], 'action'),
      );
      expect((await plans('developer')).plans.find((item) => item.caseId === id)).toMatchObject({ state: 'WAITING_DEBTOR', canAct: true });
    }
    // Above the threshold: the manager validates it (question 86), never the Developer who asked for it.
    const id = await makeCase(test.s.officerA, [100_000], 'INDIVIDUAL');
    expect((await call('developer', 'POST', '/payment-plans', { caseId: id, months: 8, method: 'CHEQUE', expected: 100_000 })).status).toBe(200);
    const [plan] = await rows<{ id: string; status: string }>('SELECT id, status FROM payment_plans WHERE case_id = $1', [id]);
    expect(plan!.status).toBe('PENDING_MANAGER');
    expect((await plans('developer')).canValidate).toBe(false);
    expect((await call('developer', 'PUT', `/payment-plans/requests/${plan!.id}`, { decision: 'APPROVED', version: 1 })).status).toBe(403);
    expect((await call('manager', 'PUT', `/payment-plans/requests/${plan!.id}`, { decision: 'APPROVED', version: 1 })).status).toBe(204);
    // Told to whoever asked for it.
    expect(JSON.stringify((await call('developer', 'GET', '/notifications')).body)).toContain('a validé l’échéancier');
  });

  it('acts on a case of a Director too, by the API and by PostgreSQL (19/12/2026, « sans limite »)', async () => {
    const theirs = await makeCase(test.s.director, [100_000], 'INDIVIDUAL');
    await pay('director', theirs, cheque(1000));
    await pay('developer', theirs, cheque(1000));
    const [received, recorded] = await paymentsOf(theirs);
    expect(await set('developer', theirs, received!.id, 'CASHED')).toBe(204);
    await asDeveloper(
      async (tx) => tx.$executeRaw`SELECT app.change_payment(${theirs}::uuid, ${recorded!.id}::uuid, 'CASHED', '', ${await versionOf(recorded!.id)})`,
    );
    expect(await paymentsOf(theirs)).toEqual([
      { id: received!.id, status: 'CASHED' },
      { id: recorded!.id, status: 'CASHED' },
    ]);
    expect((await call('developer', 'POST', '/payment-plans', { caseId: theirs, months: 3, method: 'TRANSFER', expected: 98_000 })).status).toBe(200);
    expect(await rows('SELECT requested_by, on_behalf_of_id FROM payment_plans WHERE case_id = $1', [theirs])).toEqual([
      { requested_by: test.s.developer, on_behalf_of_id: null },
    ]);
  });
});

describe('installments', () => {
  const rowsOf = (count: number) => Array.from({ length: count }, (_, index) => ({ number: index + 1, dueOn: `2026-0${index + 1}-15`, amount: 1000 }));
  it('are filled in order by what was paid; one missed makes a default (question 145)', () => {
    expect(installmentStates(rowsOf(4), 1500, '2026-03-20')).toMatchObject({
      installments: [{ state: 'PAID' }, { state: 'MISSED' }, { state: 'MISSED' }, { state: 'UPCOMING' }],
      missed: 2,
      left: 2500,
    });
    expect(installmentStates(rowsOf(2), 0, '2026-01-15').installments.map((row) => row.state)).toEqual(['UPCOMING', 'UPCOMING']);
  });
});

describe('follow-up of the plans (17/12/2026)', () => {
  const plans = async (as: string) => plansData.parse((await call(as, 'GET', '/payment-plans')).body);
  /**
   * 10:30 in Paris, today or the next day the firm writes on: PostgreSQL keeps its own clock, and an e-mail asked there
   * expires at the end of the next such day (`sendingDeadline`). A date written here would be days late, or early.
   */
  const inHours = () => {
    // Not a range of hours: those by default apply (an empty one would close the day).
    const hours = contactHours(() => 'défaut');
    const days = Array.from({ length: 7 }, (_, index) => addDays(today, index));
    const open = days.find((day) => !hours.outsideHours('EMAIL', day, '10:30'))!;
    return new Date(startOfDay(open).getTime() + 10.5 * 3_600_000);
  };
  let worker: MailWorker;
  beforeAll(async () => {
    worker = startMailWorker(test, { now: inHours });
    // Everything of the firm that is still between brackets: no e-mail would leave.
    const fields = firmGroups()
      .flatMap((group) => group.items)
      .find((item) => item.id === 'cabinet')!
      .blocks.flatMap((block) => block.fields);
    const samples: Record<string, string> = { siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP' };
    for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? '')))
      await setting(`firm.cabinet.${field.id}`, samples[field.id] ?? 'Valeur du cabinet');
  });
  afterAll(() => worker.stop());
  const follow = (maintenance = false) => followPlans(worker.asWorker, async () => maintenance, inHours);
  /** A running plan of `count` installments of 300 €, the first due `first` days from today, on a case reachable by e-mail. */
  const running = async (first: number, count = 3, officer: string | null = test.s.officerA) => {
    const id = await makeCase(officer, [count * 30_000], 'INDIVIDUAL');
    expect(
      (await call(officer ? 'officerA' : 'manager', 'POST', '/payment-plans', { caseId: id, months: count, method: 'TRANSFER', expected: count * 30_000 }))
        .status,
    ).toBe(200);
    await rows("UPDATE payment_plans SET status = 'ACTIVE' WHERE case_id = $1", [id]);
    await rows("UPDATE installments SET due_on = (now() AT TIME ZONE 'Europe/Paris')::date + $2::int + (number - 1) * 30 WHERE case_id = $1", [id, first]);
    await rows("UPDATE cases SET first_letter_reference = $2, first_letter_on = (now() AT TIME ZONE 'Europe/Paris')::date - 60 WHERE id = $1", [
      id,
      `LR-2026-${String(reference).slice(-4)}`,
    ]);
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, is_primary) VALUES ($1, $2, 'EMAIL', 'Comptabilité', $3, $3, 'CREDITOR', true)",
      [id, creditor, `compta-${id.slice(-6)}@exemple.fr`],
    );
    return id;
  };
  const statusOf = async (id: string) =>
    (await rows<{ status: string }>('SELECT status FROM payment_plans WHERE case_id = $1 ORDER BY created_at DESC LIMIT 1', [id]))[0]?.status;
  const sendingsOf = async (id: string) =>
    rows<{ template: string; created_by: string | null }>('SELECT template, created_by FROM sendings WHERE case_id = $1 ORDER BY created_at', [id]);

  it('applies the months of the mandate of the creditor, not those of Paramètres alone', async () => {
    const [other] = await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Médiatel') RETURNING id");
    await rows(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent,
         interest_mode, contract_rate_bp, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, '2026-01-01', 800, 1200, 3, 500, true, 'CONTRACT', 1000, true, 5, 'BUSINESS')`,
      [other!.id],
    );
    const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Débiteur Médiatel') RETURNING id");
    const [made] = await rows<{ id: string }>(
      "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ('LGR-2026-79001', $1, $2, $3, 'OVERDUE') RETURNING id",
      [other!.id, debtor!.id, test.s.officerA],
    );
    await rows(
      "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', (now() AT TIME ZONE 'Europe/Paris')::date - 90, (now() AT TIME ZONE 'Europe/Paris')::date - 60, 40000, 40000)",
      [made!.id, other!.id],
    );
    const shown = planSimulation.parse((await call('officerA', 'GET', `/payment-plans/simulation/${made!.id}`)).body);
    expect(shown.thresholdMonths).toBe(3);
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: made!.id, months: 4, method: 'TRANSFER', expected: shown.balance })).status).toBe(200);
    expect(await rows('SELECT status, threshold_months FROM payment_plans WHERE case_id = $1', [made!.id])).toEqual([
      { status: 'PENDING_MANAGER', threshold_months: 3 },
    ]);
    // Shown in the list, where it belongs, and to the manager in « Demandes à valider ».
    expect((await plans('officerA')).plans.find((item) => item.caseId === made!.id)?.state).toBe('PENDING_MANAGER');
    expect((await plans('manager')).requests.find((item) => item.caseId === made!.id)).toMatchObject({ kind: 'MANAGER', flag: 'Au-delà de 3 mois' });
  });

  it('« Annuler le plan »: whoever acts on the case, with a reason, at the version shown; the Director reads only', async () => {
    const id = await running(10);
    const plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    const path = `/payment-plans/${plan.id}/cancellation`;
    expect((await call('officerB', 'POST', path, { reason: 'Erreur', version: plan.version })).status).toBe(404);
    expect((await call('director', 'POST', path, { reason: 'Erreur', version: plan.version })).status).toBe(403);
    expect((await call('officerA', 'POST', path, { reason: '', version: plan.version })).status).toBe(422);
    expect((await call('officerA', 'POST', path, { reason: 'Erreur', version: plan.version + 1 })).status).toBe(409);
    expect((await call('officerA', 'POST', path, { reason: 'Accord trouvé autrement', version: plan.version })).status).toBe(204);
    expect(await rows('SELECT status, cancel_reason, cancelled_by FROM payment_plans WHERE id = $1', [plan.id])).toEqual([
      { status: 'CANCELLED', cancel_reason: 'Accord trouvé autrement', cancelled_by: test.s.officerA },
    ]);
    expect(await rows("SELECT visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'PLAN_CANCELLED'", [id])).toEqual([
      { visible_to_creditor: true },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'PLAN_CANCELLED' AND entity_id = $1", [id])).toEqual([{ params: { months: 3 } }]);
    const shown = (await plans('officerA')).plans.find((item) => item.id === plan.id)!;
    expect(shown).toMatchObject({ state: 'CANCELLED', cancelReason: 'Accord trouvé autrement' });
    expect((await call('officerA', 'POST', path, { reason: 'Encore', version: shown.version })).status).toBe(409);
  });

  it('« Supprimer » a plan never signed: gone with its installments, kept in the history; a running plan is only cancelled', async () => {
    const id = await running(10);
    const plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    // Running (signed): refused, it is cancelled with a reason.
    expect((await call('officerA', 'POST', `/payment-plans/${plan.id}/deletion`, { version: plan.version })).status).toBe(409);
    const balance = planSimulation.parse((await call('officerA', 'GET', `/payment-plans/simulation/${id}`)).body).balance;
    await call('officerA', 'POST', `/payment-plans/${plan.id}/revision`, { months: 4, method: 'CHEQUE', expected: balance, version: plan.version });
    const draft = (await plans('officerA')).plans.find((item) => item.caseId === id && item.state === 'WAITING_DEBTOR')!;
    const path = `/payment-plans/${draft.id}/deletion`;
    expect((await call('officerB', 'POST', path, { version: draft.version })).status).toBe(404);
    expect((await call('director', 'POST', path, { version: draft.version })).status).toBe(403);
    expect((await call('officerA', 'POST', path, { version: draft.version + 1 })).status).toBe(409);
    expect((await call('officerA', 'POST', path, { version: draft.version })).status).toBe(204);
    expect(await rows('SELECT count(*)::int AS n FROM payment_plans WHERE id = $1', [draft.id])).toEqual([{ n: 0 }]);
    expect(await rows('SELECT count(*)::int AS n FROM installments WHERE plan_id = $1', [draft.id])).toEqual([{ n: 0 }]);
    expect(await rows('SELECT status FROM payment_plans WHERE case_id = $1', [id])).toEqual([{ status: 'CANCELLED' }]);
    expect(await rows("SELECT title, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'PLAN_DISCARDED'", [id])).toEqual([
      { title: 'Échéancier supprimé', visible_to_creditor: true },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'PLAN_DISCARDED' AND entity_id = $1", [id])).toEqual([{ params: { months: 4 } }]);
    expect((await plans('officerA')).plans.filter((item) => item.caseId === id && item.state !== 'CANCELLED')).toEqual([]);
    expect((await call('officerA', 'POST', path, { version: draft.version })).status).toBe(404);
  });

  it('« Supprimer » a plan that ended without being signed; one that was accepted stays, even cancelled (22/12/2026)', async () => {
    const id = await running(10);
    await rows('UPDATE payment_plans SET accepted_at = now() WHERE case_id = $1', [id]);
    const listed = async () => (await plans('officerA')).plans.filter((item) => item.caseId === id);
    const accepted = (await listed())[0]!;
    expect(accepted.canDelete).toBe(false);
    await call('officerA', 'POST', `/payment-plans/${accepted.id}/cancellation`, { reason: 'Erreur', version: accepted.version });
    const closed = (await listed())[0]!;
    expect(closed).toMatchObject({ state: 'CANCELLED', canDelete: false });
    expect((await call('officerA', 'POST', `/payment-plans/${closed.id}/deletion`, { version: closed.version })).status).toBe(409);
    const balance = planSimulation.parse((await call('officerA', 'GET', `/payment-plans/simulation/${id}`)).body).balance;
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 4, method: 'CHEQUE', expected: balance })).status).toBe(200);
    const draft = (await listed()).find((item) => item.state === 'WAITING_DEBTOR')!;
    expect(draft.canDelete).toBe(true);
    // The Director reads it, and does not act on the case of someone else.
    expect((await plans('director')).plans.find((item) => item.id === draft.id)).toMatchObject({ canDelete: false });
    await call('officerA', 'POST', `/payment-plans/${draft.id}/cancellation`, { reason: 'Erreur de saisie', version: draft.version });
    const ended = (await listed()).find((item) => item.id === draft.id)!;
    expect(ended).toMatchObject({ state: 'CANCELLED', canDelete: true });
    const path = `/payment-plans/${ended.id}/deletion`;
    expect((await call('officerB', 'POST', path, { version: ended.version })).status).toBe(404);
    expect((await call('director', 'POST', path, { version: ended.version })).status).toBe(403);
    expect((await call('officerA', 'POST', path, { version: draft.version })).status).toBe(409);
    expect((await call('officerA', 'POST', path, { version: ended.version })).status).toBe(204);
    expect((await listed()).map((item) => item.id)).toEqual([closed.id]);
  });

  it('« Modifier le plan » of a running plan: a new version replaces it at once, never a 409, and its approvals are redone', async () => {
    const id = await running(10);
    const plan = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    const balance = planSimulation.parse((await call('officerA', 'GET', `/payment-plans/simulation/${id}`)).body).balance;
    const path = `/payment-plans/${plan.id}/revision`;
    expect((await call('director', 'POST', path, { months: 4, method: 'CHEQUE', expected: balance, version: plan.version })).status).toBe(403);
    expect((await call('officerA', 'POST', path, { months: 4, method: 'CHEQUE', expected: balance + 1, version: plan.version })).status).toBe(409);
    expect((await call('officerA', 'POST', path, { months: 4, method: 'CHEQUE', expected: balance, version: plan.version })).status).toBe(200);
    const after = await rows<{ id: string; status: string; replaces_id: string | null; months: number }>(
      'SELECT id, status, replaces_id, months FROM payment_plans WHERE case_id = $1 ORDER BY created_at',
      [id],
    );
    expect(after.map(({ status, replaces_id, months }) => ({ status, replaces_id, months }))).toEqual([
      { status: 'CANCELLED', replaces_id: null, months: 3 },
      { status: 'WAITING_DEBTOR', replaces_id: plan.id, months: 4 },
    ]);
    const listed = (await plans('officerA')).plans.filter((item) => item.caseId === id);
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ state: 'WAITING_DEBTOR', replacesOn: today, expiresOn: addDays(today, 5) });
    // Beyond the months of the mandate, the new version waits for the manager, as any plan.
    const again = listed[0]!;
    expect(
      (await call('officerA', 'POST', `/payment-plans/${again.id}/revision`, { months: 8, method: 'CHEQUE', expected: balance, version: again.version }))
        .status,
    ).toBe(200);
    expect(await statusOf(id)).toBe('PENDING_MANAGER');
  });

  it('the worker writes the default past the tolerance, the plan on track again once caught up, then done once paid', async () => {
    const id = await running(-9, 2);
    await follow();
    expect(await statusOf(id)).toBe('DEFAULT');
    expect(await rows("SELECT title, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'PLAN_DEFAULT'", [id])).toEqual([
      { title: 'Échéancier en défaut', visible_to_creditor: true },
    ]);
    // In default, the plan suspends no reminder: as in default it is shown.
    expect((await plans('officerA')).plans.find((item) => item.caseId === id)?.state).toBe('DEFAULT');
    await pay('officerA', id, cheque(30_000));
    await follow();
    expect(await statusOf(id)).toBe('ACTIVE');
    await pay('officerA', id, cheque(30_000));
    await follow();
    expect(await statusOf(id)).toBe('DONE');
    expect(await rows("SELECT title FROM case_events WHERE case_id = $1 AND kind IN ('PLAN_RESUMED', 'PLAN_DONE') ORDER BY occurred_at", [id])).toEqual([
      { title: 'Échéancier de nouveau à jour' },
      { title: 'Échéancier terminé' },
    ]);
    expect((await plans('officerA')).plans.find((item) => item.caseId === id)?.state).toBe('DONE');
  });

  it('a plan proposed and not signed within 5 days expires (26/12/2026; 15 before), the officer is told, and another plan may be asked', async () => {
    const id = await makeCase(test.s.officerA, [60_000], 'INDIVIDUAL');
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 2, method: 'TRANSFER', expected: 60_000 })).status).toBe(200);
    // By the calendar of Paris, as the application counts: across a change of hour, 5 times 24 hours may be 6 days ago.
    const proposed = (days: number) =>
      rows(
        "UPDATE payment_plans SET proposed_at = (now() AT TIME ZONE 'Europe/Paris' - make_interval(days => $2)) AT TIME ZONE 'Europe/Paris' WHERE case_id = $1",
        [id, days],
      );
    await proposed(5);
    await follow();
    expect(await statusOf(id)).toBe('WAITING_DEBTOR');
    await proposed(6);
    await follow();
    expect(await statusOf(id)).toBe('EXPIRED');
    expect(await rows("SELECT user_id FROM notifications WHERE case_id = $1 AND kind = 'PLAN_EXPIRED'", [id])).toEqual([{ user_id: test.s.officerA }]);
    expect(JSON.stringify((await call('officerA', 'GET', '/notifications')).body)).toContain('a expiré sans signature');
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: id, months: 2, method: 'TRANSFER', expected: 60_000 })).status).toBe(200);
  });

  it('reminds each installment once, before its date, then tells it unpaid the day after; never twice, never during a maintenance', async () => {
    const soon = await running(2);
    const missed = await running(-1);
    expect((await follow(true)).queued).toBe(0);
    expect(await sendingsOf(soon)).toEqual([]);
    const first = await follow();
    expect(first.queued).toBeGreaterThanOrEqual(2);
    expect(await sendingsOf(soon)).toEqual([{ template: 'INSTALLMENT', created_by: null }]);
    expect(await sendingsOf(missed)).toEqual([{ template: 'INSTALLMENT_MISSED', created_by: null }]);
    expect(await rows("SELECT name, actor_kind::text FROM outbox WHERE payload->>'case' = $1", [soon])).toEqual([
      { name: 'case-reminder', actor_kind: 'SYSTEM' },
    ]);
    await follow();
    expect(await sendingsOf(soon)).toHaveLength(1);
    expect(await sendingsOf(missed)).toHaveLength(1);
    expect(await rows('SELECT kind FROM installment_notices WHERE case_id = $1', [missed])).toEqual([{ kind: 'MISSED' }]);
    // Then the worker sends them, without an author, as any reminder: the unpaid one with the last day of the tolerance.
    await worker.run();
    const sent = worker.simulated.splice(0);
    const told = sent.find((mail) => mail.to.startsWith(`compta-${missed.slice(-6)}`));
    // The unpaid one names the last day of the tolerance: eight days after its date.
    expect(told?.html).toContain(csvDay(addDays(today, 7)));
    expect(sent.some((mail) => mail.to.startsWith(`compta-${soon.slice(-6)}`))).toBe(true);
    expect(await rows('SELECT status FROM sendings WHERE case_id = $1', [missed])).toEqual([{ status: 'SENT' }]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'REMINDER_SENT'", [missed])).toEqual([
      { title: 'E-mail automatique envoyé', detail: 'E-mail · échéance impayée' },
    ]);
  });

  it('sends nothing on a suspended case, nor on a plan that is not running on track', async () => {
    const disputed = await running(2);
    await rows("UPDATE cases SET status = 'DISPUTE' WHERE id = $1", [disputed]);
    const waiting = await makeCase(test.s.officerA, [60_000], 'INDIVIDUAL');
    expect((await call('officerA', 'POST', '/payment-plans', { caseId: waiting, months: 2, method: 'TRANSFER', expected: 60_000 })).status).toBe(200);
    await rows("UPDATE installments SET due_on = (now() AT TIME ZONE 'Europe/Paris')::date + 2 + (number - 1) * 30 WHERE case_id = $1", [waiting]);
    await follow();
    expect(await sendingsOf(disputed)).toEqual([]);
    expect(await sendingsOf(waiting)).toEqual([]);
  });

  it('« Exporter »: the plans of the list with its filters, the search in the body, written in the audit log', async () => {
    const id = await running(10);
    const shown = (await plans('officerA')).plans.find((item) => item.caseId === id)!;
    const exported = await test.call('POST', '/staff/payment-plans/export?format=csv&tab=ok&officer=' + test.s.officerA, {
      as: 'officerA',
      body: { query: shown.debtor },
    });
    expect(exported.status).toBe(200);
    const text = new TextDecoder().decode(exported.body as Uint8Array);
    expect(text).toContain('Prochaine échéance');
    expect(text).toContain(shown.debtor);
    // Another officer exports nothing of it.
    const other = await test.call('POST', '/staff/payment-plans/export?format=csv', { as: 'officerB', body: { query: shown.debtor } });
    expect(new TextDecoder().decode(other.body as Uint8Array)).not.toContain(shown.debtor);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'PLANS_EXPORTED' ORDER BY occurred_at")).toEqual([
      { params: { count: 1 } },
      { params: { count: 0 } },
    ]);
  });

  it('nobody but the worker follows the plans', async () => {
    await expect(asOfficer((tx) => tx.$queryRaw`SELECT * FROM app.follow_plans()`)).rejects.toThrow();
    await expect(asOfficer((tx) => tx.$queryRaw`SELECT * FROM app.installment_notices_due()`)).rejects.toThrow();
  });
});
