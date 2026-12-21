import { caseDetail, INVOICE_REFERENCE, invoiceReferenceText } from '@legarec/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import type { Actor } from '../../platform/database/actor';

let test: TestApp;
let reference = 83_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const staff = (userId: string, role: 'CLAIMS_OFFICER' | 'COLLECTION_MANAGER' | 'DIRECTOR'): Actor => ({ kind: 'staff', userId, role, delegations: [] });
const change = (as: string, id: string, invoiceId: string, state: unknown) =>
  test.call('PUT', `/staff/cases/${id}/invoices/${invoiceId}/state`, { as, body: { state } });
/** A case of `officer` for creditor A, with one invoice of 1 000 € due long ago. */
const withInvoice = async (officer: string | null) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('COMPANY', $1) RETURNING id", [`Statuts ${(reference += 1)}`]);
  const [made] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status) VALUES ($1, $2, $3, $4, 'OVERDUE') RETURNING id",
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, officer],
  );
  const [invoice] = await rows<{ id: string; reference: string; state: string }>(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-01-01', '2026-02-01', 100000, 100000) RETURNING id, reference, state",
    [made!.id, test.s.creditorA],
  );
  return { id: made!.id, invoice: invoice! };
};
const stateOf = async (invoiceId: string) => (await rows<{ state: string }>('SELECT state FROM case_invoices WHERE id = $1', [invoiceId]))[0]?.state;

beforeAll(async () => {
  test = await startApp();
});
afterAll(async () => {
  await test.stop();
});

describe('the reference of an invoice (17/12/2026)', () => {
  it('is drawn for every invoice, « LGR- » and eight characters, never a case reference, and never changes', async () => {
    const { invoice } = await withInvoice(test.s.officerA);
    expect(invoice.reference).toMatch(INVOICE_REFERENCE);
    expect(invoice.reference).not.toMatch(/^LGR-\d{4}-\d{5}$/u);
    expect(invoice.state).toBe('TO_PROCESS');
    await expect(rows("UPDATE case_invoices SET reference = 'LGR-AAAAAAAA' WHERE id = $1", [invoice.id])).rejects.toThrow(/never changes/u);
    // Neither a case reference, nor letters that may be mistaken (0, O, 1, I, L).
    const [{ id: other }] = (await rows<{ id: string }>('SELECT case_id AS id FROM case_invoices WHERE id = $1', [invoice.id])) as [{ id: string }];
    for (const wrong of ['LGR-2026-00001', 'LGR-ABCDEF0O', 'LGR-ABCDEFIL'])
      await expect(
        rows(
          "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, reference) VALUES ($1, $2, $3, '2026-01-01', '2026-02-01', 1, 1, $4)",
          [other, test.s.creditorA, `X-${wrong}`, wrong],
        ),
      ).rejects.toThrow(/case_invoices_reference/u);
  });

  it('is unique in the whole database', async () => {
    const { invoice } = await withInvoice(test.s.officerA);
    const { id } = await withInvoice(test.s.officerB);
    await expect(
      rows(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, reference) VALUES ($1, $2, 'F-2', '2026-01-01', '2026-02-01', 1, 1, $3)",
        [id, test.s.creditorA, invoice.reference],
      ),
    ).rejects.toThrow(/case_invoices_reference_key/u);
    expect(await rows("SELECT count(*)::int AS n FROM case_invoices WHERE reference !~ '^LGR-[A-HJKMNP-Z2-9]{8}$'")).toEqual([{ n: 0 }]);
  });

  it('is drawn for whoever writes the invoice, and typed by nobody: the team, and the case opened through the API', async () => {
    const { id } = await withInvoice(test.s.officerA);
    const officer = staff(test.s.officerA, 'CLAIMS_OFFICER');
    await test.pool.run(officer, (tx) =>
      tx.caseInvoice.create({
        data: {
          caseId: id,
          creditorId: test.s.creditorA,
          number: 'F-9',
          issuedOn: new Date('2026-01-01'),
          dueOn: new Date('2026-02-01'),
          claimedCents: 500,
          principalCents: 500,
          createdBy: test.s.officerA,
        },
      }),
    );
    expect((await rows<{ reference: string }>("SELECT reference FROM case_invoices WHERE case_id = $1 AND number = 'F-9'", [id]))[0]?.reference).toMatch(
      INVOICE_REFERENCE,
    );
    await expect(
      test.pool.run(
        officer,
        (
          tx,
        ) => tx.$executeRaw`INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents, created_by, reference)
        VALUES (${id}::uuid, ${test.s.creditorA}::uuid, 'F-10', '2026-01-01', '2026-02-01', 1, 1, ${test.s.officerA}::uuid, 'LGR-ABCDEFGH')`,
      ),
    ).rejects.toThrow(/permission denied/u);
    // Shown on the case page and to the debtor, beside the number of the creditor.
    const detail = caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body);
    expect(detail.invoices.map((invoice) => invoice.reference)).toEqual([expect.stringMatching(INVOICE_REFERENCE), expect.stringMatching(INVOICE_REFERENCE)]);
  });

  it('finds the invoice in the search of the whole space', async () => {
    const { invoice } = await withInvoice(test.s.officerA);
    // As stored, as the screens show it, in small letters with spaces, and without any sign (21/12/2026).
    const shown = invoiceReferenceText(invoice.reference);
    for (const query of [invoice.reference, shown, shown.toLowerCase().replaceAll('-', ' '), shown.replaceAll('-', '')]) {
      const found = await test.call('POST', '/staff/search', { as: 'officerA', body: { query } });
      expect(found.status).toBe(200);
      expect(found.body).toContainEqual(expect.objectContaining({ kind: 'INVOICE', id: `f:${invoice.id}` }));
    }
    // Not to an officer who does not see the case.
    const hidden = await test.call('POST', '/staff/search', { as: 'officerB', body: { query: invoice.reference } });
    expect(hidden.body).not.toContainEqual(expect.objectContaining({ id: `f:${invoice.id}` }));
  });
});

describe('the status of an invoice (17/12/2026)', () => {
  it('is changed by whoever acts on the case, with a line in its history, and back with « Annuler »', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    expect((await change('officerA', id, invoice.id, 'DUPLICATE_REQUEST')).status).toBe(204);
    expect(await stateOf(invoice.id)).toBe('DUPLICATE_REQUEST');
    expect(await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'INVOICE_STATE_CHANGED'", [id])).toEqual([
      { title: 'Statut de facture modifié', detail: `F-1 (${invoice.reference}) : À traiter → Demande de duplicata`, visible_to_creditor: false },
    ]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'INVOICE_STATE_CHANGED' AND entity_id = $1", [id])).toEqual([
      { params: { invoiceId: invoice.id } },
    ]);
    expect((await change('officerA', id, invoice.id, 'TO_PROCESS')).status).toBe(204);
    expect(await stateOf(invoice.id)).toBe('TO_PROCESS');
    const detail = caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body);
    expect(detail.invoices[0]).toMatchObject({ id: invoice.id, state: 'TO_PROCESS', reference: invoice.reference });
  });

  it('takes a known status only, of an invoice of this case', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    const other = await withInvoice(test.s.officerA);
    expect((await change('officerA', id, invoice.id, 'PAID')).status).toBe(422);
    expect((await change('officerA', id, other.invoice.id, 'PLAN')).status).toBe(404);
    expect((await change('officerA', id, 'pas-un-identifiant', 'PLAN')).status).toBe(404);
    expect(await stateOf(other.invoice.id)).toBe('TO_PROCESS');
  });

  it('is refused where it would say something false: partly paid without a payment, given up once paid, closed under a plan (21/12/2026)', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    expect((await change('officerA', id, invoice.id, 'PARTIAL')).body).toMatchObject({ code: 'NOT_AVAILABLE' });
    const [plan] = await rows<{ id: string }>(
      `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
       VALUES ($1, $2, 100000, 3, 'TRANSFER', current_date + 10, 'ACTIVE', 6, false, $3) RETURNING id`,
      [id, test.s.creditorA, test.s.officerA],
    );
    const refused = await change('officerA', id, invoice.id, 'CREDITED');
    expect([refused.status, refused.body]).toMatchObject([409, { code: 'PLAN_IN_PROGRESS' }]);
    await rows("UPDATE payment_plans SET status = 'DEFAULT' WHERE id = $1", [plan!.id]);
    expect((await change('officerA', id, invoice.id, 'CREDITED')).status).toBe(204);
    const detail = caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body);
    expect(detail.totals.left).toBe(0);
    expect(detail.invoices[0]).toMatchObject({ state: 'CREDITED', amount: 0, waived: 100_000 });
    // Disputed, it stays owed.
    expect((await change('officerA', id, invoice.id, 'DISPUTED')).status).toBe(204);
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'officerA' })).body).invoices[0]).toMatchObject({ amount: 100_000, waived: 0 });
  });

  it('is never changed on a case of someone else: the other officer, the Director on the case of an officer', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    expect((await change('officerB', id, invoice.id, 'IN_PROGRESS')).status).toBe(404);
    // The Director reads it, and changes nothing of it.
    expect((await change('director', id, invoice.id, 'IN_PROGRESS')).status).toBe(403);
    expect(caseDetail.parse((await test.call('GET', `/staff/cases/${id}`, { as: 'director' })).body).invoices[0]?.state).toBe('TO_PROCESS');
    expect((await change('manager', id, invoice.id, 'IN_PROGRESS')).status).toBe(204);
    const own = await withInvoice(test.s.director);
    expect((await change('director', own.id, own.invoice.id, 'IN_PROGRESS')).status).toBe(204);
    // Nor by the creditors, of this case or another.
    for (const as of ['partnerA', 'partnerB']) expect((await change(as, id, invoice.id, 'SETTLED')).status).toBe(403);
    expect(await stateOf(invoice.id)).toBe('IN_PROGRESS');
  });

  it('is checked again by PostgreSQL: the policies of the case, and the creditor reads their own invoices only', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    const changed = await test.pool.run(
      staff(test.s.officerB, 'CLAIMS_OFFICER'),
      (tx) => tx.$executeRaw`UPDATE case_invoices SET state = 'SETTLED' WHERE id = ${invoice.id}::uuid`,
    );
    expect(changed).toBe(0);
    const director = await test.pool.run(
      staff(test.s.director, 'DIRECTOR'),
      (tx) => tx.$executeRaw`UPDATE case_invoices SET state = 'SETTLED' WHERE id = ${invoice.id}::uuid`,
    );
    expect(director).toBe(0);
    // The team writes the status, never what is paid.
    await expect(
      test.pool.run(
        staff(test.s.officerA, 'CLAIMS_OFFICER'),
        (tx) => tx.$executeRaw`UPDATE case_invoices SET principal_paid_cents = 1 WHERE id = ${invoice.id}::uuid`,
      ),
    ).rejects.toThrow(/permission denied/u);
    const read = (actor: Actor) =>
      test.pool.run(
        actor,
        (tx) => tx.$queryRaw<{ state: string; reference: string }[]>`SELECT state, reference FROM case_invoices WHERE case_id = ${id}::uuid`,
      );
    expect(await read({ kind: 'partner', userId: test.s.partnerB, creditorId: test.s.creditorB })).toEqual([]);
    expect(await read({ kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA })).toEqual([
      { state: 'TO_PROCESS', reference: invoice.reference },
    ]);
    expect(await stateOf(invoice.id)).toBe('TO_PROCESS');
  });

  it('follows the facts the database knows: a payment, an active plan, a promise', async () => {
    const { id, invoice } = await withInvoice(test.s.officerA);
    const second = (
      await rows<{ id: string }>(
        "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-2', '2026-01-01', '2026-03-01', 5000, 5000) RETURNING id",
        [id, test.s.creditorA],
      )
    )[0]!.id;
    await rows("UPDATE case_invoices SET state = 'DUPLICATE_REQUEST' WHERE id = $1", [second]);
    // A call qualified « Promesse de paiement »: the invoices to process; a request of a copy waits for its copy.
    const [made] = await rows<{ id: string }>("INSERT INTO calls (case_id, creditor_id, direction, taken_by) VALUES ($1, $2, 'OUTBOUND', $3) RETURNING id", [
      id,
      test.s.creditorA,
      test.s.officerA,
    ]);
    await rows(
      "UPDATE calls SET outcome = 'PROMISE_TO_PAY', tcx_code = 'PROMESSE', qualified_at = now(), promise_cents = 1000, promise_on = current_date + 5, promise_method = 'TRANSFER' WHERE id = $1",
      [made!.id],
    );
    expect([await stateOf(invoice.id), await stateOf(second)]).toEqual(['PROMISE', 'DUPLICATE_REQUEST']);
    // Taken back: in processing.
    await rows(
      'UPDATE calls SET outcome = NULL, tcx_code = NULL, qualified_at = NULL, promise_cents = NULL, promise_on = NULL, promise_method = NULL WHERE id = $1',
      [made!.id],
    );
    expect(await stateOf(invoice.id)).toBe('IN_PROGRESS');
    // An active plan covers it; once in default, back in processing.
    const [plan] = await rows<{ id: string }>(
      `INSERT INTO payment_plans (case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
       VALUES ($1, $2, 100000, 3, 'TRANSFER', current_date + 10, 'ACTIVE', 6, false, $3) RETURNING id`,
      [id, test.s.creditorA, test.s.officerA],
    );
    expect(await stateOf(invoice.id)).toBe('PLAN');
    await rows("UPDATE payment_plans SET status = 'DEFAULT' WHERE id = $1", [plan!.id]);
    expect(await stateOf(invoice.id)).toBe('IN_PROGRESS');
  });
});
