import { depositsData, plansData, portalCase, portalCases, portalDashboard, portalDocuments } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { xlsx, zip } from '../../../test/zip';
import { storageFor } from '../../platform/storage/storage';

let test: TestApp;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, path, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });

beforeAll(async () => {
  test = await startApp();
  // Beyond the references of the test set.
  await rows("INSERT INTO number_sequences (kind, year, last_value) VALUES ('CASE', extract(year FROM now() AT TIME ZONE 'Europe/Paris')::int, 1000)");
});
afterAll(() => test.stop());

describe('the portal of the creditors', () => {
  it('shows its own cases only', async () => {
    const mine = portalCases.parse((await call('partnerA', 'GET', '/partner/portal/cases')).body);
    const ids = mine.items.map((item) => item.id);
    expect(ids).toContain(test.s.cases.ofA);
    expect(ids).not.toContain(test.s.cases.ofB);
    expect((await call('partnerA', 'GET', `/partner/portal/cases/${test.s.cases.ofB}`)).status).toBe(404);
    expect(portalCase.parse((await call('partnerB', 'GET', `/partner/portal/cases/${test.s.cases.ofB}`)).body).id).toBe(test.s.cases.ofB);
    const rate = portalDashboard
      .parse((await call('partnerA', 'GET', '/partner/portal/dashboard')).body)
      .kpis.find((item) => item.label === 'Taux de recouvrement');
    // A rate is a number too, for its gauge, or nothing at all before anything is entrusted this year.
    expect(rate?.percent === undefined ? '—' : `${rate.percent} %`).toBe(rate?.value);
  });

  it('a long plan goes from the officer to the manager, then to the creditor, then to the debtor', async () => {
    const caseId = test.s.cases.ofA;
    await rows(
      "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'P-1', '2026-09-01', '2026-10-01', 240000, 240000)",
      [caseId, test.s.creditorA],
    );
    const balance = ((await call('officerA', 'GET', `/staff/payment-plans/simulation/${caseId}`)).body as { balance: number }).balance;
    expect((await call('officerA', 'POST', '/staff/payment-plans', { caseId, months: 8, method: 'TRANSFER', expected: balance })).status).toBe(204);
    const request = plansData.parse((await call('manager', 'GET', '/staff/payment-plans')).body).requests[0]!;
    expect((await call('manager', 'PUT', `/staff/payment-plans/requests/${request.id}`, { decision: 'APPROVED', version: request.version })).status).toBe(204);
    const waiting = portalDashboard.parse((await call('partnerA', 'GET', '/partner/portal/dashboard')).body).approvals;
    expect(waiting).toContainEqual(expect.objectContaining({ id: request.id, status: 'PENDING', months: 8, total: balance }));
    expect(portalDashboard.parse((await call('partnerB', 'GET', '/partner/portal/dashboard')).body).approvals).toEqual([]);
    expect((await call('partnerB', 'POST', `/partner/portal/plans/${request.id}/decision`, { accepted: true })).status).toBe(404);
    expect(await call('partnerA', 'POST', `/partner/portal/plans/${request.id}/decision`, { accepted: false })).toMatchObject({
      status: 422,
      body: { code: 'REASON_REQUIRED' },
    });
    expect((await call('partnerA', 'POST', `/partner/portal/plans/${request.id}/decision`, { accepted: true })).status).toBe(204);
    expect((await call('partnerA', 'POST', `/partner/portal/plans/${request.id}/decision`, { accepted: true })).status).toBe(409);
    expect(await rows('SELECT status FROM payment_plans WHERE id = $1', [request.id])).toEqual([{ status: 'WAITING_DEBTOR' }]);
    expect(
      await rows('SELECT plan_decision FROM notifications WHERE plan_id = $1 AND user_id = $2 ORDER BY created_at', [request.id, test.s.officerA]),
    ).toEqual([{ plan_decision: 'APPROVED' }, { plan_decision: 'APPROVED' }]);
    expect(await rows("SELECT visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'PLAN_CREDITOR_DECIDED'", [caseId])).toEqual([
      { visible_to_creditor: true },
    ]);
    expect(portalDashboard.parse((await call('partnerA', 'GET', '/partner/portal/dashboard')).body).approvals).toContainEqual(
      expect.objectContaining({ id: request.id, status: 'ACCEPTED' }),
    );
    // The creditor follows the plan of its case, read only (17/12/2026): its state, then each installment once it runs.
    expect(portalCase.parse((await call('partnerA', 'GET', `/partner/portal/cases/${caseId}`)).body).plan).toMatchObject({
      state: 'WAITING_DEBTOR',
      total: balance,
      method: 'TRANSFER',
    });
    await rows("UPDATE payment_plans SET status = 'ACTIVE' WHERE id = $1", [request.id]);
    const followed = portalCase.parse((await call('partnerA', 'GET', `/partner/portal/cases/${caseId}`)).body).plan!;
    expect(followed.state).toBe('ON_TRACK');
    expect(followed.installments).toHaveLength(8);
    await rows("UPDATE payment_plans SET status = 'DEFAULT' WHERE id = $1", [request.id]);
    expect(portalCase.parse((await call('partnerA', 'GET', `/partner/portal/cases/${caseId}`)).body).plan?.state).toBe('DEFAULT');
    // Never that of another creditor.
    expect((await call('partnerB', 'GET', `/partner/portal/cases/${caseId}`)).status).toBe(404);
    expect(portalCase.parse((await call('partnerB', 'GET', `/partner/portal/cases/${test.s.cases.ofB}`)).body).plan).toBeNull();
    await rows("UPDATE payment_plans SET status = 'CANCELLED' WHERE id = $1", [request.id]);
  });

  it('gives its rate of recovery as a number too, the one its gauge draws (13/12/2026)', async () => {
    // The plan above entrusted an invoice this year: there is a rate.
    const kpis = portalDashboard.parse((await call('partnerA', 'GET', '/partner/portal/dashboard')).body).kpis;
    const rate = kpis.find((item) => item.label === 'Taux de recouvrement');
    expect(rate?.percent).toEqual(expect.any(Number));
    expect(rate?.value).toBe(`${rate?.percent} %`);
    // Amounts are no rates: no gauge for them.
    expect(kpis.filter((item) => item.percent !== undefined)).toEqual([rate]);
  });
});

describe('a claim deposited by a creditor', () => {
  const claim = (some: object = {}) => ({
    debtor: 'Menuiserie Arnal',
    siret: '512 334 871 00088',
    email: 'Compta@Arnal.example',
    phone: '04 76 00 00 21',
    address: '18 chemin des Scieurs, 38500 Voiron',
    attachments: [],
    invoices: [{ number: 'MA-1', issuedOn: '2026-08-28', dueOn: '2026-09-27', amount: 486_000 }],
    ...some,
  });

  const deposits = async (as = 'manager') => depositsData.parse((await call(as, 'GET', '/staff/deposits')).body);
  const pendingOf = async (name: string) => (await deposits()).items.find((item) => item.debtor === name)!;

  it('waits for the team before it becomes a case (question 155), then opens one held by nobody under the mandate in force', async () => {
    expect(await call('partnerA', 'POST', '/partner/portal/claims', claim())).toMatchObject({ status: 409, body: { code: 'NO_MANDATE' } });
    await rows(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, '2026-01-01', 800, 1200, 6, 500, true, 'NONE', true, 5, 'BUSINESS')`,
      [test.s.creditorA],
    );
    const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    const file = await test.call('POST', '/partner/portal/attachments', { as: 'partnerA', file: pdf, headers: { 'content-type': 'application/pdf' } });
    expect(file.status, JSON.stringify(file.body)).toBe(200);
    const { id: attachment } = file.body as { id: string };
    // Another creditor cannot take the file of A.
    expect((await call('partnerB', 'POST', '/partner/portal/claims', claim({ attachments: [attachment] }))).status).toBe(409);
    const before = await rows<{ cases: number; debtors: number }>(
      'SELECT (SELECT count(*)::int FROM cases) AS cases, (SELECT count(*)::int FROM debtors) AS debtors',
    );
    const deposited = await call('partnerA', 'POST', '/partner/portal/claims', claim({ attachments: [attachment] }));
    expect(deposited.status, JSON.stringify(deposited.body)).toBe(204);
    // Nothing of the debtor before the team: neither a case nor a debtor, and the file waits.
    expect(await rows('SELECT (SELECT count(*)::int FROM cases) AS cases, (SELECT count(*)::int FROM debtors) AS debtors')).toEqual(before);
    expect(await rows('SELECT case_id FROM documents WHERE id = $1', [attachment])).toEqual([{ case_id: null }]);
    // The same file cannot go with a second deposit that waits (the same answer as a file that is not its own).
    expect((await call('partnerA', 'POST', '/partner/portal/claims', claim({ debtor: 'Autre Débiteur', siret: '', attachments: [attachment] }))).status).toBe(
      409,
    );
    const waiting = await pendingOf('Menuiserie Arnal');
    // The liar, let in by the guard as a Director, reads none of them in PostgreSQL.
    expect(depositsData.parse((await call('liar', 'GET', '/staff/deposits')).body)).toEqual({ items: [], count: 0 });
    expect(waiting).toMatchObject({
      creditorId: test.s.creditorA,
      identifier: 'SIRET 512 334 871 00088',
      total: 486_000,
      files: 1,
      email: 'Compta@Arnal.example',
    });
    // Read by the Director, the Developer as them (19/12/2026) and the manager alone; the creditor reads none of them.
    for (const as of ['director', 'developerAlone'])
      expect(
        (await deposits(as)).items.some((item) => item.id === waiting.id),
        as,
      ).toBe(true);
    for (const as of ['officerA', 'partnerA']) expect((await call(as, 'GET', '/staff/deposits')).status, as).toBe(403);
    expect((await call('officerA', 'POST', `/staff/deposits/${waiting.id}/accept`, { expectedTotal: 486_000 })).status).toBe(403);
    // What was shown is what is opened.
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/accept`, { expectedTotal: 1 })).body).toEqual({ code: 'CHANGED' });
    const accepted = await call('manager', 'POST', `/staff/deposits/${waiting.id}/accept`, { expectedTotal: 486_000 });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    const caseId = (accepted.body as { caseId: string }).caseId;
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/accept`, { expectedTotal: 486_000 })).body).toEqual({ code: 'CHANGED' });
    const [opened] = await rows<{ id: string; officer_id: string | null; status: string; reference: string }>(
      "SELECT c.id, c.officer_id, c.status, c.reference FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE d.siren = '512334871'",
    );
    expect(opened).toMatchObject({ id: caseId, officer_id: null, status: 'NEW' });
    expect(opened!.reference).toMatch(/^LGR-\d{4}-\d{5}$/u);
    expect(await rows('SELECT kind, status, source FROM case_contacts WHERE case_id = $1 ORDER BY kind', [caseId])).toEqual([
      { kind: 'PHONE', status: 'UNVERIFIED', source: 'CREDITOR' },
      { kind: 'EMAIL', status: 'UNVERIFIED', source: 'CREDITOR' },
    ]);
    expect(await rows('SELECT case_id FROM documents WHERE id = $1', [attachment])).toEqual([{ case_id: caseId }]);
    expect(((await call('manager', 'GET', `/staff/cases/${caseId}`)).body as { principal: number }).principal).toBe(486_000);
    expect(
      await rows(
        "SELECT title, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind IN ('CASE_DEPOSITED', 'DEPOSIT_ACCEPTED') ORDER BY occurred_at",
        [caseId],
      ),
    ).toEqual([
      { title: 'Créance déposée par le créancier', visible_to_creditor: true },
      { title: 'Dossier ouvert par le cabinet', visible_to_creditor: true },
    ]);
    // Once decided, the deposit keeps nothing of the debtor.
    expect(await rows('SELECT status, debtor_name, siret, email, invoices, opened_case FROM claim_deposits WHERE id = $1', [waiting.id])).toEqual([
      { status: 'ACCEPTED', debtor_name: null, siret: null, email: null, invoices: null, opened_case: caseId },
    ]);
    expect(await rows("SELECT action FROM audit_log WHERE action LIKE 'DEPOSIT%' AND entity_id = $1", [caseId])).toEqual([{ action: 'DEPOSIT_ACCEPTED' }]);
    expect(portalCases.parse((await call('partnerA', 'GET', '/partner/portal/cases')).body).items.some((item) => item.id === caseId)).toBe(true);
    expect(portalCases.parse((await call('partnerB', 'GET', '/partner/portal/cases')).body).items.some((item) => item.id === caseId)).toBe(false);
    // Twice: refused, its own case being open.
    expect(await call('partnerA', 'POST', '/partner/portal/claims', claim())).toMatchObject({ status: 409, body: { code: 'CASE_EXISTS' } });
    await rows(
      `INSERT INTO mandates (creditor_id, starts_on, amicable_rate_bp, litigation_rate_bp, plan_months_without_consent, discount_max_bp, litigation_needs_consent, interest_mode, fixed_indemnity, reporting_day, scenario)
       VALUES ($1, '2026-01-01', 800, 1200, 6, 500, true, 'NONE', true, 5, 'BUSINESS')`,
      [test.s.creditorB],
    );
    // Under another name: the same answer as for any SIREN, the name it gave on its case, a check asked of the team.
    expect((await call('partnerB', 'POST', '/partner/portal/claims', claim({ debtor: 'Autre Nom SARL' }))).status).toBe(204);
    const other = await pendingOf('Autre Nom SARL');
    expect((await call('director', 'POST', `/staff/deposits/${other.id}/accept`, { expectedTotal: other.total })).status).toBe(200);
    // In their own name.
    expect(await rows('SELECT decided_by, on_behalf_of_id FROM claim_deposits WHERE id = $1', [other.id])).toEqual([
      { decided_by: test.s.director, on_behalf_of_id: null },
    ]);
    const theirs = portalCases.parse((await call('partnerB', 'GET', '/partner/portal/cases')).body).items.find((item) => item.debtor === 'Autre Nom SARL');
    expect(theirs).toBeDefined();
    expect(await rows("SELECT visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'DEPOSITED_NAME'", [theirs!.id])).toEqual([
      { visible_to_creditor: false },
    ]);
    // A debtor first named by a creditor: the team, opening under the confirmed name, replaces it.
    expect(await rows("SELECT name, name_confirmed FROM debtors WHERE siren = '512334871'")).toEqual([{ name: 'Menuiserie Arnal', name_confirmed: false }]);
  });

  it('is refused with a reason, kept 30 days without what the creditor gave nor its files, and never in the audit', async () => {
    const pdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n% refusée\n%%EOF\n');
    const file = await test.call('POST', '/partner/portal/attachments', { as: 'partnerA', file: pdf, headers: { 'content-type': 'application/pdf' } });
    expect(file.status, JSON.stringify(file.body)).toBe(200);
    const { id: attachment } = file.body as { id: string };
    const sent = await call('partnerA', 'POST', '/partner/portal/claims', claim({ debtor: 'Studio Refusé', siret: '', attachments: [attachment] }));
    expect(sent.status, JSON.stringify(sent.body)).toBe(204);
    const waiting = await pendingOf('Studio Refusé');
    expect(waiting.identifier).toBe('Particulier');
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/refuse`, { reason: 'non' })).status).toBe(422);
    const reason = 'Facture déjà réglée selon le créancier lui-même';
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/refuse`, { reason })).status).toBe(204);
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/refuse`, { reason })).body).toEqual({ code: 'CHANGED' });
    expect((await call('manager', 'POST', `/staff/deposits/${waiting.id}/accept`, { expectedTotal: waiting.total })).body).toEqual({ code: 'CHANGED' });
    expect((await call('manager', 'POST', `/staff/deposits/${randomUUID()}/refuse`, { reason })).status).toBe(404);
    expect(await rows('SELECT status, reason, debtor_name, invoices FROM claim_deposits WHERE id = $1', [waiting.id])).toEqual([
      { status: 'REFUSED', reason, debtor_name: null, invoices: null },
    ]);
    expect(JSON.stringify(await rows("SELECT params FROM audit_log WHERE action = 'DEPOSIT_REFUSED'"))).not.toContain('réglée');
    // Its file, without a case, goes 30 days after it was sent, with those never deposited.
    await rows("UPDATE documents SET created_at = now() - interval '31 days' WHERE id = $1", [attachment]);
    const { admin } = test.database;
    await admin.query('SET ROLE legarec_retention');
    try {
      expect((await admin.query<{ removed: number }>('SELECT app.purge_waiting_files() AS removed')).rows[0]!.removed).toBeGreaterThanOrEqual(1);
    } finally {
      await admin.query('RESET ROLE');
    }
    expect(await rows('SELECT purged_at IS NOT NULL AS purged, title FROM documents WHERE id = $1', [attachment])).toEqual([
      { purged: true, title: 'Pièce supprimée' },
    ]);
    expect((await deposits()).items.some((item) => item.id === waiting.id)).toBe(false);
    // Purged 30 days after the decision; one waiting stays.
    await rows("UPDATE claim_deposits SET decided_at = now() - interval '31 days' WHERE id = $1", [waiting.id]);
    await rows("DELETE FROM claim_deposits WHERE status <> 'PENDING' AND decided_at < now() - interval '30 days'");
    expect(await rows('SELECT id FROM claim_deposits WHERE id = $1', [waiting.id])).toEqual([]);
  });

  it('keeps to 500 a day for a creditor', async () => {
    await rows(
      `INSERT INTO claim_deposits (creditor_id, deposited_by, debtor_name, invoices, total_cents, invoice_count)
       SELECT $1, $2, 'X', '[{"number":"N","issuedOn":"2026-01-01","dueOn":"2026-02-01","amount":1}]'::jsonb, 1, 1 FROM generate_series(1, 500)`,
      [test.s.creditorB, test.s.partnerB],
    );
    const refused = await call('partnerB', 'POST', '/partner/portal/claims', claim({ debtor: 'Un de trop', siret: '' }));
    expect(refused.status, JSON.stringify(refused.body)).toBe(429);
    await rows("DELETE FROM claim_deposits WHERE creditor_id = $1 AND debtor_name = 'X'", [test.s.creditorB]);
  });
});

describe('an import of claims', () => {
  const send = (as: string, content: string | Uint8Array, type = 'text/csv') =>
    test.call('POST', '/partner/portal/imports', {
      as,
      file: typeof content === 'string' ? new TextEncoder().encode(content) : content,
      headers: { 'content-type': type },
    });
  const CSV = [
    '﻿debiteur;siret;email;telephone;adresse;numero_facture;date_emission;date_echeance;montant_ttc',
    'Garage Valmont;;compta@valmont.example;;45 route de Lyon, 38000 Grenoble;L-1;16/08/2026;16/09/2026;1 250,50',
    'Garage Valmont;;compta@valmont.example;;45 route de Lyon, 38000 Grenoble;L-2;16/09/2026;16/10/2026;"2 000,00"',
    'Studio Pixelia;;;;3 rue des Arts, 75011 Paris;SP-9;;12/10/2026;400',
    'Studio Pixelia;;;;3 rue des Arts, 75011 Paris;SP-10;01/10/2026;12/10/2026;1.2OO,00',
  ].join('\r\n');

  it('reads every line, creates nothing before the confirmation, then deposits each claim', async () => {
    const before = await rows<{ n: number }>('SELECT count(*)::int AS n FROM cases');
    const answer = await send('partnerA', CSV);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const report = answer.body as { id: string; lines: number; valid: number; total: number; errors: { line: number }[] };
    expect(report).toMatchObject({ lines: 4, valid: 2, total: 325_050 });
    expect(report.errors.map((error) => error.line)).toEqual([4, 5]);
    expect(await rows<{ n: number }>('SELECT count(*)::int AS n FROM cases')).toEqual(before);
    // Not that of another creditor.
    expect((await call('partnerB', 'POST', `/partner/portal/imports/${report.id}/confirm`)).status).toBe(404);
    const done = await call('partnerA', 'POST', `/partner/portal/imports/${report.id}/confirm`);
    expect(done).toMatchObject({ status: 200, body: { created: 2, pending: 2 } });
    // Deposited, waiting for the team (question 155): no case before.
    expect(await rows("SELECT count(*)::int AS n FROM case_invoices WHERE number IN ('L-1', 'L-2')")).toEqual([{ n: 0 }]);
    expect(await rows("SELECT invoice_count, total_cents::int AS total FROM claim_deposits WHERE debtor_name = 'Garage Valmont'")).toEqual([
      { invoice_count: 2, total: 325_050 },
    ]);
    expect((await call('partnerA', 'POST', `/partner/portal/imports/${report.id}/confirm`)).status).toBe(404);
    // Confirmed, it keeps no copy of the debtors.
    expect(await rows('SELECT claims, errors FROM claim_imports WHERE id = $1', [report.id])).toEqual([{ claims: [], errors: [] }]);
  });

  it('reads an Excel workbook, and refuses one that would inflate beyond its ceiling', async () => {
    const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const head = ['debiteur', 'siret', 'email', 'telephone', 'adresse', 'numero_facture', 'date_emission', 'date_echeance', 'montant_ttc'];
    const book = xlsx([head, ['Atelier Brun', '', '', '', '2 rue Haute, 69001 Lyon', 'X-1', '01/09/2026', '01/10/2026', '980,00']]);
    const read = await send('partnerA', book, XLSX);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body).toMatchObject({ lines: 1, valid: 1, total: 98_000 });
    const bomb = zip([{ name: 'xl/worksheets/sheet1.xml', data: '0'.repeat(25 * 1024 * 1024) }]);
    expect(await send('partnerA', bomb, XLSX)).toMatchObject({ status: 422, body: { code: 'UNREADABLE' } });
  });

  it('keeps every address and number of a debtor, on its lines or several in one cell, and opens them as contacts', async () => {
    const lines = [
      'debiteur;siret;email;telephone;adresse;numero_facture;date_emission;date_echeance;montant_ttc',
      'Cave Morel;;compta@morel.example;01 23 45 67 89;8 quai Nord, 69002 Lyon;M-1;01/09/2026;01/10/2026;100',
      'Cave Morel;;Compta@Morel.example | direction@morel.example;06 11 22 33 44 | +33 1 23 45 67 89;8 quai Nord, 69002 Lyon;M-2;01/09/2026;01/10/2026;200',
      'Cave Morel;;pas-une-adresse;;8 quai Nord, 69002 Lyon;M-3;01/09/2026;01/10/2026;300',
    ].join('\r\n');
    const answer = await send('partnerA', lines);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const report = answer.body as { id: string; valid: number; contacts: number; errors: { line: number }[] };
    // The same address and the same number written twice count once; a wrong address refuses its line only.
    expect(report).toMatchObject({ valid: 2, contacts: 2 });
    expect(report.errors.map((error) => error.line)).toEqual([4]);
    expect((await call('partnerA', 'POST', `/partner/portal/imports/${report.id}/confirm`)).status).toBe(200);
    const [waiting] = await rows<{ id: string; email: string; phone: string; other_emails: string[]; other_phones: string[]; total: number }>(
      "SELECT id, email, phone, other_emails, other_phones, total_cents::int AS total FROM claim_deposits WHERE debtor_name = 'Cave Morel' AND status = 'PENDING'",
    );
    expect(waiting).toMatchObject({
      email: 'compta@morel.example',
      phone: '01 23 45 67 89',
      other_emails: ['direction@morel.example'],
      other_phones: ['06 11 22 33 44'],
    });
    const shown = depositsData.parse((await call('manager', 'GET', '/staff/deposits')).body).items.find((item) => item.id === waiting!.id);
    expect(shown).toMatchObject({ otherEmails: ['direction@morel.example'], otherPhones: ['06 11 22 33 44'] });
    const accepted = await call('manager', 'POST', `/staff/deposits/${waiting!.id}/accept`, { expectedTotal: waiting!.total });
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    expect(
      await rows('SELECT kind, value, is_primary FROM case_contacts WHERE case_id = $1 ORDER BY kind, is_primary DESC', [
        (accepted.body as { caseId: string }).caseId,
      ]),
    ).toEqual([
      { kind: 'PHONE', value: '01 23 45 67 89', is_primary: true },
      { kind: 'PHONE', value: '06 11 22 33 44', is_primary: false },
      { kind: 'EMAIL', value: 'compta@morel.example', is_primary: true },
      { kind: 'EMAIL', value: 'direction@morel.example', is_primary: false },
    ]);
    // Opened, the deposit forgets them.
    expect(await rows('SELECT other_emails, other_phones FROM claim_deposits WHERE id = $1', [waiting!.id])).toEqual([{ other_emails: [], other_phones: [] }]);
  });

  it('lets the Director import for a creditor and opens each debtor at once', async () => {
    const lines = [
      'debiteur;siret;email;telephone;adresse;numero_facture;date_emission;date_echeance;montant_ttc',
      'Ferme Aubry;;contact@aubry.example | gerant@aubry.example;04 11 22 33 44;2 route Haute, 26000 Valence;A-1;01/09/2026;01/10/2026;150',
      'Ferme Aubry;;;;2 route Haute, 26000 Valence;A-2;02/09/2026;02/10/2026;50',
      'Atelier Brun;;;;9 rue Basse, 26000 Valence;B-1;01/09/2026;01/10/2026;80',
    ].join('\r\n');
    const upload = (as: string, creditor: string) =>
      test.call('POST', `/staff/imports/creditors/${creditor}`, {
        as,
        file: new TextEncoder().encode(lines),
        headers: { 'content-type': 'text/csv', 'idempotency-key': randomUUID() },
      });
    // The Director alone; never for an unknown creditor.
    expect((await upload('manager', test.s.creditorA)).status).toBe(403);
    expect((await upload('director', randomUUID())).status).toBe(404);
    const answer = await upload('director', test.s.creditorA);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const report = answer.body as { id: string; valid: number; contacts: number };
    expect(report).toMatchObject({ valid: 3, contacts: 1 });
    // Neither the creditor nor another account confirms it; nor a number other than the one shown.
    expect((await call('partnerA', 'POST', `/partner/portal/imports/${report.id}/confirm`)).status).toBe(404);
    expect((await call('director', 'POST', `/staff/imports/${report.id}/confirm`, { expected: 2 })).status).toBe(409);
    const done = await call('director', 'POST', `/staff/imports/${report.id}/confirm`, { expected: 3 });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toEqual({ created: 3, pending: 0 });
    const opened = await rows<{ id: string; officer_id: string | null; status: string }>(
      "SELECT c.id, c.officer_id, c.status FROM cases c WHERE c.deposited_name IN ('Ferme Aubry', 'Atelier Brun') ORDER BY c.deposited_name DESC",
    );
    expect(opened.map(({ officer_id, status }) => ({ officer_id, status }))).toEqual([
      { officer_id: null, status: 'NEW' },
      { officer_id: null, status: 'NEW' },
    ]);
    expect(await rows('SELECT number, claimed_cents FROM case_invoices WHERE case_id = $1 ORDER BY number', [opened[0]!.id])).toEqual([
      { number: 'A-1', claimed_cents: 15000 },
      { number: 'A-2', claimed_cents: 5000 },
    ]);
    // Imported or deposited, each invoice has its Legarec reference and is to process (17/12/2026).
    expect(await rows('SELECT state, reference ~ $2 AS referenced FROM case_invoices WHERE case_id = $1', [opened[0]!.id, '^LGR-[A-HJKMNP-Z2-9]{8}$'])).toEqual(
      [
        { state: 'TO_PROCESS', referenced: true },
        { state: 'TO_PROCESS', referenced: true },
      ],
    );
    expect(await rows("SELECT count(*)::int AS n FROM case_invoices WHERE reference !~ '^LGR-[A-HJKMNP-Z2-9]{8}$'")).toEqual([{ n: 0 }]);
    expect(await rows('SELECT kind, value, is_primary FROM case_contacts WHERE case_id = $1 ORDER BY kind, is_primary DESC', [opened[0]!.id])).toEqual([
      { kind: 'PHONE', value: '04 11 22 33 44', is_primary: true },
      { kind: 'EMAIL', value: 'contact@aubry.example', is_primary: true },
      { kind: 'EMAIL', value: 'gerant@aubry.example', is_primary: false },
    ]);
    // Never told as deposited by the creditor; nothing left waiting; the audit says how many.
    expect(await rows("SELECT kind FROM case_events WHERE case_id = $1 AND kind IN ('CASE_DEPOSITED', 'DEPOSIT_ACCEPTED')", [opened[0]!.id])).toEqual([
      { kind: 'DEPOSIT_ACCEPTED' },
    ]);
    expect(await rows("SELECT count(*)::int AS n FROM claim_deposits WHERE by_staff AND status = 'PENDING'")).toEqual([{ n: 0 }]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'CLAIMS_IMPORTED'")).toEqual([{ params: { count: 2 } }]);
    // Once only.
    expect((await call('director', 'POST', `/staff/imports/${report.id}/confirm`, { expected: 3 })).status).toBe(404);
  });

  it('cuts a number too long in what it says of a line', async () => {
    const answer = await send(
      'partnerA',
      `debiteur;siret;email;telephone;adresse;numero_facture;date_emission;date_echeance;montant_ttc\r\nX;123;;;;${'9'.repeat(5000)};;;1`,
    );
    const { errors } = answer.body as { errors: { message: string }[] };
    expect(answer.status).toBe(200);
    expect(errors[0]!.message.length).toBeLessThan(80);
  });

  it('refuses what is not a table of claims', async () => {
    expect((await send('partnerA', '<html><script>alert(1)</script></html>', 'text/html')).status).toBe(422);
    expect((await send('partnerA', new Uint8Array([0xff, 0xfe, 0x00]), 'text/csv')).status).toBe(422);
    const missing = (await send('partnerA', 'debiteur;montant\r\nX;10')).body as { errors: { message: string }[]; valid: number };
    expect(missing.valid).toBe(0);
    expect(missing.errors[0]?.message).toMatch(/^Colonnes manquantes/u);
  });

  it('separates the street, the postal code and the city of an imported address (22/12/2026)', async () => {
    const lines = [
      'debiteur;siret;email;telephone;adresse;code_postal;ville;numero_facture;date_emission;date_echeance;montant_ttc',
      'Adresse Une;;;;12 rue Haute;1000;Bourg-en-Bresse;AD-1;01/09/2026;01/10/2026;150',
      'Adresse Deux;;;;"3 RUE BASSE 69003 LYON CEDEX 03";;;AD-2;01/09/2026;01/10/2026;150',
      'Adresse Trois;;;;5 rue Neuve, 75011 Paris;75011;Paris;AD-3;01/09/2026;01/10/2026;150',
      'Adresse Quatre;;;;Lieu-dit Les Aubiers;;;AD-4;01/09/2026;01/10/2026;150',
    ].join('\r\n');
    const answer = await test.call('POST', `/staff/imports/creditors/${test.s.creditorA}`, {
      as: 'director',
      file: new TextEncoder().encode(lines),
      headers: { 'content-type': 'text/csv', 'idempotency-key': randomUUID() },
    });
    expect(answer.body, JSON.stringify(answer.body)).toMatchObject({ valid: 4, errors: [] });
    const { id } = answer.body as { id: string };
    expect(await call('director', 'POST', `/staff/imports/${id}/confirm`, { expected: 4 })).toMatchObject({ status: 200, body: { created: 4 } });
    expect(
      await rows(
        "SELECT debtor_address AS street, debtor_postal_code AS code, debtor_city AS city FROM cases WHERE deposited_name LIKE 'Adresse %' ORDER BY deposited_name",
      ),
    ).toEqual([
      { street: '3 RUE BASSE', code: '69003', city: 'LYON CEDEX 03' },
      { street: 'Lieu-dit Les Aubiers', code: null, city: null },
      { street: '5 rue Neuve', code: '75011', city: 'Paris' },
      { street: '12 rue Haute', code: '01000', city: 'Bourg-en-Bresse' },
    ]);
  });

  it.each([
    ['12 rue Haute, 69003 Lyon, France', ['12 rue Haute', '69003', 'Lyon']],
    ['12 rue Haute - 69003 LYON FRANCE', ['12 rue Haute', '69003', 'LYON']],
    ['12 rue de France\n97200 FORT DE FRANCE', ['12 rue de France', '97200', 'FORT DE FRANCE']],
    ['BP 12345, F-95700 Roissy-en-France', ['BP 12345', '95700', 'Roissy-en-France']],
    ['12 rue Haute, Lyon 69003', ['12 rue Haute', '69003', 'Lyon']],
    ["8 bis av. de l'Église 13001 Marseille", ["8 bis av. de l'Église", '13001', 'Marseille']],
    ['12345 route de Lyon', [null, null, null]],
    ['69003 Lyon', [null, null, null]],
    ['12 rue Haute, Lyon', [null, null, null]],
  ])('reads « %s »', async (address, parts) => {
    const [found] = await rows<{ street: string; postal_code: string; city: string }>('SELECT * FROM app.address_parts($1)', [address]);
    expect([found!.street, found!.postal_code, found!.city]).toEqual(parts);
  });
});

describe('the documents of a creditor', () => {
  let count = 0;
  /** A file as the team keeps it, on a case or waiting for one. */
  const file = async (title: string, change: Record<string, unknown> = {}) => {
    const row: Record<string, unknown> = {
      case_id: test.s.cases.ofA,
      creditor_id: test.s.creditorA,
      category: 'EVIDENCE',
      kind: 'PDF',
      title,
      original_name: `piece-${(count += 1)}.pdf`,
      storage_key: randomUUID(),
      size_bytes: 215_040,
      sha256: 'a'.repeat(64),
      source: 'UPLOAD',
      scan_status: 'CLEAN',
      scanned_at: new Date(),
      ...change,
    };
    const names = Object.keys(row);
    const [made] = await rows<{ id: string }>(
      `INSERT INTO documents (${names.join(', ')}) VALUES (${names.map((_, index) => `$${index + 1}`).join(', ')}) RETURNING id`,
      Object.values(row),
    );
    return made!.id;
  };
  const read = async (as: string) => {
    const answer = await call(as, 'GET', '/partner/portal/documents');
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return portalDocuments.parse(answer.body).items;
  };

  it('are those shared with it on its own cases, and never those of another creditor', async () => {
    const shared = { shared_with_creditor_at: new Date(), shared_by: test.s.manager };
    const ofA = await file('Mise en demeure du 02/11/2026', shared);
    const kept = await file('Note interne du gestionnaire');
    const ofB = await file('Quittance du 05/11/2026', { ...shared, case_id: test.s.cases.ofB, creditor_id: test.s.creditorB, kind: 'JPEG' });
    // Sent by the creditor itself, waiting for its claim: it reads the row, yet it is no document of the team.
    const waiting = await file('Pièce déposée', { case_id: null, creditor_id: null, source: 'CREDITOR', uploaded_by_creditor: test.s.creditorA });
    const erased = await file('Pièce effacée', { ...shared, purged_at: new Date() });

    const [reference] = await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [test.s.cases.ofA]);
    const mine = await read('partnerA');
    expect(mine).toEqual([
      { id: ofA, name: 'Mise en demeure du 02/11/2026', meta: `PDF · 210 Ko · dossier ${reference!.reference}`, extension: 'PDF', available: true },
    ]);
    for (const id of [kept, ofB, waiting, erased]) expect(mine.map((item) => item.id)).not.toContain(id);
    const theirs = await read('partnerB');
    expect(theirs.map((item) => item.id)).toEqual([ofB]);
    expect(theirs[0]).toMatchObject({ extension: 'JPG' });
    // Neither the name of the file as it was sent, nor where it is kept.
    expect(JSON.stringify([mine, theirs])).not.toMatch(/piece-|storage|sha256/u);
  });

  it('are downloaded under a neutral name by their creditor alone, shared, clean and kept (question 199)', async () => {
    const bytes = Buffer.from('%PDF-1.4\n%%EOF\n');
    const stored = await storageFor(test.config).put(bytes);
    const shared = { shared_with_creditor_at: new Date(), shared_by: test.s.manager, storage_key: stored.key, original_name: 'releve-dupont.pdf' };
    const ofA = await file('Courrier partagé', shared);
    const answer = await call('partnerA', 'GET', `/partner/portal/documents/${ofA}/file`);
    expect(answer.status).toBe(200);
    expect(Buffer.from(answer.body as Uint8Array)).toEqual(bytes);
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="document.pdf"');
    // Another creditor, a file not shared, one erased, one not there: all the same answer.
    const kept = await file('Note interne');
    const erased = await file('Effacé', { ...shared, storage_key: randomUUID(), purged_at: new Date() });
    expect((await call('partnerB', 'GET', `/partner/portal/documents/${ofA}/file`)).status).toBe(404);
    for (const id of [kept, erased, randomUUID()]) expect((await call('partnerA', 'GET', `/partner/portal/documents/${id}/file`)).status, id).toBe(404);
    for (const as of ['director', 'manager', 'officerA', 'developer', 'debtorA'])
      expect((await call(as, 'GET', `/partner/portal/documents/${ofA}/file`)).status, as).toBeGreaterThanOrEqual(401);
  });

  it('are closed to the team and to who is not signed in', async () => {
    for (const as of ['director', 'manager', 'officerA', 'developer', 'debtorA'])
      expect((await call(as, 'GET', '/partner/portal/documents')).status, as).toBeGreaterThanOrEqual(401);
    expect((await test.call('GET', '/partner/portal/documents')).status).toBe(401);
  });
});

describe('the statement of a creditor (question 197)', () => {
  const text = (body: unknown) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(body as Uint8Array);

  it('lists its cases, payments and remittances of the period, and nothing of another creditor', async () => {
    const [a] = await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [test.s.cases.ofA]);
    const [b] = await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [test.s.cases.ofB]);
    const pay = (caseId: string, creditorId: string, cents: number, on: string) =>
      rows(
        `WITH p AS (INSERT INTO payments (case_id, creditor_id, method, amount_cents, status, label, received_on, recorded_by)
           VALUES ($1, $2, 'TRANSFER', $3, 'TO_RECONCILE', 'VIR', $4, $5) RETURNING id, case_id, creditor_id)
         INSERT INTO payment_allocations (case_id, creditor_id, payment_id, component, amount_cents) SELECT p.case_id, p.creditor_id, p.id, 'OVERPAYMENT', $3 FROM p`,
        [caseId, creditorId, cents, on, test.s.manager],
      );
    await pay(test.s.cases.ofA, test.s.creditorA, 123456, '2026-11-20');
    await pay(test.s.cases.ofB, test.s.creditorB, 98700, '2026-11-21');
    const answer = await call('partnerA', 'GET', '/partner/portal/statement?from=2026-11-16&to=2026-12-15');
    expect(answer.status).toBe(200);
    expect(answer.headers.get('content-type')).toMatch(/^text\/csv/u);
    // Named after the period alone.
    expect(answer.headers.get('content-disposition')).toBe('attachment; filename="releve-2026-11-16-au-2026-12-15.csv"');
    const csv = text(answer.body);
    expect(csv.startsWith('\uFEFFRelevé du 16/11/2026 au 15/12/2026')).toBe(true);
    expect(csv).toContain(`20/11/2026;${a!.reference};`);
    expect(csv).toContain(';Virement;1234,56;Reçu');
    expect(csv).not.toContain(b!.reference);
    expect(csv).not.toContain('987,00');
    // Outside the period, the payment is not there.
    expect(text((await call('partnerA', 'GET', '/partner/portal/statement?from=2026-12-01&to=2026-12-15')).body)).not.toContain('20/11/2026');
    expect(text((await call('partnerB', 'GET', '/partner/portal/statement?from=2026-11-16&to=2026-12-15')).body)).not.toContain(a!.reference);
  });

  it('refuses a period backwards or longer than a year, and is closed to the team', async () => {
    for (const query of ['from=2026-12-15&to=2026-11-16', 'from=2025-01-01&to=2026-12-31', 'from=2026-11-16', 'from=x&to=y'])
      expect((await call('partnerA', 'GET', `/partner/portal/statement?${query}`)).status, query).toBeGreaterThanOrEqual(400);
    expect((await call('partnerA', 'GET', '/partner/portal/statement?from=2026-01-01&to=2026-12-31')).status).toBe(200);
    for (const as of ['director', 'manager', 'officerA', 'developer', 'debtorA'])
      expect((await call(as, 'GET', '/partner/portal/statement?from=2026-11-16&to=2026-12-15')).status, as).toBeGreaterThanOrEqual(401);
  });
});
