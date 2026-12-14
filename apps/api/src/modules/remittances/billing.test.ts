import { billingData, CENTS_SEPARATOR_OPTIONS, billingStatistics, formatCents, monthsAfter, remittanceDraft } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import type { Actor } from '../../platform/database/actor';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';

let test: TestApp;
let reference = 80_000;
let chequeNumber = 5_000_000;
let manual = 9_500;
let siren = 0;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const read = async (as = 'director') => {
  const answer = await call(as, 'GET', '/billing');
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return billingData.parse(answer.body);
};
const statistics = async (query = '', as = 'director') => {
  const answer = await call(as, 'GET', `/billing/statistics${query}`);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return billingStatistics.parse(answer.body);
};
const year = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 4);
const written = async () =>
  (
    await rows<{ documents: string; numbers: string }>(
      "SELECT (SELECT count(*) FROM billing_documents) AS documents, (SELECT coalesce(sum(last_value), 0) FROM number_sequences WHERE kind <> 'CASE') AS numbers",
    )
  )[0]!;

/** A creditor at 8 %, with an opening fee of 50 € and a confirmed account. */
const creditorWith = async (name: string) => {
  const [creditor] = await rows<{ id: string }>(
    'INSERT INTO creditors (name, legal_name, address, postal_code, city, siren) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id',
    [name, `${name} SAS`, '14 rue des Tanneurs', '69007', 'Lyon', String(402_000_000 + (siren += 1))],
  );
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
  return { creditor: creditor!.id, mandate: mandate!.id, siren: String(402_000_000 + siren) };
};
/** A case paid by a cheque cashed yesterday, then remitted: the invoice of the commission is made by the validation. */
const remitted = async (name: string) => {
  const made = await creditorWith(name);
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', 'Débiteur', $1) RETURNING id", [
    String(510_000_000 + reference),
  ]);
  const [opened] = await rows<{ id: string }>(
    "INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, mandate_id, status) VALUES ($1, $2, $3, $4, $5, 'OVERDUE') RETURNING id",
    [`LGR-2026-${(reference += 1)}`, made.creditor, debtor!.id, test.s.officerA, made.mandate],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-1', '2026-06-01', '2026-07-01', 150000, 150000)",
    [opened!.id, made.creditor],
  );
  const cheque = {
    method: 'CHEQUE',
    amount: 150_000,
    chequeNumber: String((chequeNumber += 1)),
    bank: 'Banque Rhône',
    receivedOn: '2026-11-02',
    depositedOn: null,
  };
  expect((await call('officerA', 'POST', `/cases/${opened!.id}/payments`, cheque)).status).toBe(204);
  for (const { id, version } of await rows<{ id: string; version: number }>('SELECT id, version FROM payments WHERE case_id = $1', [opened!.id]))
    expect((await call('officerA', 'PUT', `/cases/${opened!.id}/payments/${id}`, { status: 'CASHED', version })).status).toBe(204);
  await rows("UPDATE payments SET settled_at = now() - interval '1 day' WHERE case_id = $1", [opened!.id]);
  const shown = remittanceDraft.parse((await call('director', 'GET', '/remittances/draft')).body);
  const ready = shown.rows.filter((item) => item.state === 'READY');
  const done = await call('director', 'POST', '/remittances', {
    until: shown.until,
    expected: ready.map((item) => ({ creditorId: item.creditorId, toPay: item.toPay, accountId: item.accountId! })),
    retained: [],
  });
  expect(done.status, JSON.stringify(done.body)).toBe(200);
  return made;
};
/** An invoice that no remittance settled, entered as the remittances write theirs. */
const lone = async (creditor: string, net: number) => {
  const id = randomUUID();
  const vat = Math.round(net * 0.2);
  await rows(
    `INSERT INTO billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, created_by)
     VALUES ($1, 'INVOICE', $2, $3, (now() AT TIME ZONE 'Europe/Paris')::date, $4, $5, $6, $7)`,
    [id, `FA-${year()}-${(manual += 1)}`, creditor, net, vat, net + vat, test.s.director],
  );
  await rows("INSERT INTO billing_lines (document_id, label, net_cents, vat_cents, gross_cents) VALUES ($1, 'Frais de procédure', $2, $3, $4)", [
    id,
    net,
    vat,
    net + vat,
  ]);
  return id;
};
/** A credit note on an invoice, as `app.issue_credit_note` writes it. */
const credit = async (invoice: string, creditor: string, net: number) => {
  const vat = Math.round(net * 0.2);
  await rows(
    `INSERT INTO billing_documents (kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, corrected_id, reason, scope, follow_up, created_by)
     VALUES ('CREDIT_NOTE', $1, $2, (now() AT TIME ZONE 'Europe/Paris')::date, $3, $4, $5, $6, 'Erreur de taux', 'PARTIAL', 'DEDUCTED', $7)`,
    [`AV-${year()}-${(manual += 1)}`, creditor, net, vat, net + vat, invoice, test.s.director],
  );
};

beforeAll(async () => {
  test = await startApp();
});
afterAll(() => test.stop());

describe('the billing of the firm', () => {
  it('is read by the Director and by those acting for them, and by nobody else', async () => {
    // The administrative delegation of the Developer reads the billing as the manager's (question 275).
    for (const as of ['director', 'manager', 'developer']) expect((await call(as, 'GET', '/billing')).status, as).toBe(200);
    const body = {
      type: 'INVOICE',
      templateId: 'forfait',
      clientId: test.s.creditorA,
      lines: [{ label: 'Forfait', quantity: 1, unitPrice: 45_000 }],
      terms: [],
      draft: false,
    };
    for (const as of ['officerA', 'officerB', 'developerAlone']) {
      expect(await call(as, 'GET', '/billing'), as).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
      expect(await call(as, 'GET', '/billing/statistics'), as).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
      expect(await call(as, 'POST', '/billing', body), as).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    }
    for (const as of ['partnerA', 'debtorA']) expect((await call(as, 'GET', '/billing')).status, as).toBeGreaterThanOrEqual(401);
    expect((await test.call('GET', '/staff/billing')).status).toBe(401);
  });

  it('shows nothing that does not exist: no invoice yet, no quote, no contract, and the number the first invoice would take', async () => {
    const data = await read();
    expect(data.documents).toEqual([]);
    expect(data.nextNumbers).toEqual({ INVOICE: `FA-${year()}-0001`, QUOTE: `DE-${year()}-0001`, CONTRACT: `CT-${year()}-0001` });
    expect(data.stats.map((item) => item.value)).toEqual([`0 · ${formatCents(0)}`, '0 actif']);
    expect(data.stats.map((item) => item.label)).toEqual(['Devis en attente', 'Contrats']);
    expect(await statistics()).toMatchObject({
      label: year(),
      invoiced: { net: 0, gross: 0, count: 0, previous: 0 },
      collected: { amount: 0, count: 0, previous: 0 },
      due: { amount: 0, count: 0 },
      late: { amount: 0, count: 0 },
      delay: { days: null, count: 0 },
      creditors: [],
    });
    expect(data.stats[1]!.sub).toBe('0 à renouveler, 0 à signer');
    // The clients are the creditors in activity, as they are recorded.
    expect(data.clients.map((item) => item.id)).toEqual(expect.arrayContaining([test.s.creditorA, test.s.creditorB]));
    // The identity of the firm comes from the settings, brackets included.
    expect(data.firm).toMatchObject({ name: 'LEGAREC', siren: '[SIREN]', vat: '[N° TVA]' });
  });

  it('lists the invoices issued, with the status the remittance and the credit notes give them', async () => {
    const delta = await remitted('Matériaux Delta');
    await rows(
      "INSERT INTO creditor_contacts (creditor_id, name, title, email, is_main) VALUES ($1, 'Hélène Brun', 'Directrice financière', 'hb@delta.test', true)",
      [delta.creditor],
    );
    const issued = await lone(delta.creditor, 100_000);
    const partly = await lone(delta.creditor, 50_000);
    await credit(partly, delta.creditor, 10_000);
    const cancelled = await lone(delta.creditor, 20_000);
    await credit(cancelled, delta.creditor, 20_000);

    const data = await read('manager');
    const mine = data.documents.filter((item) => item.client === 'Matériaux Delta');
    expect(mine).toHaveLength(4);
    expect(
      mine.every((item) => item.type === 'INVOICE' && item.duration === null && item.idLine === `SIREN ${delta.siren.replace(/(\d{3})(?=\d)/gu, '$1 ')}`),
    ).toBe(true);
    const commission = mine.find((item) => !([issued, partly, cancelled] as string[]).includes(item.id))!;
    // 8 % of 1 500 € and the opening fee of 50 €, with VAT.
    expect(commission).toMatchObject({
      number: `FA-${year()}-0001`,
      subject: 'Honoraires de recouvrement · Frais d’ouverture de dossier',
      amount: 20_400,
      status: 'Déduite du reversement',
      tone: 'success',
    });
    expect(mine.find((item) => item.id === issued)).toMatchObject({ subject: 'Frais de procédure', amount: 120_000, status: 'Émise', tone: 'marine' });
    expect(mine.find((item) => item.id === partly)).toMatchObject({ status: 'Avoir partiel', tone: 'warning' });
    expect(mine.find((item) => item.id === cancelled)).toMatchObject({ status: 'Annulée par avoir', tone: 'neutral' });
    expect(data.nextNumbers.INVOICE).toBe(`FA-${year()}-0002`);
    expect(data.clients.find((item) => item.id === delta.creditor)).toEqual({
      id: delta.creditor,
      name: 'Matériaux Delta',
      legal: 'Matériaux Delta SAS',
      siren: delta.siren.replace(/(\d{3})(?=\d)/gu, '$1 '),
      address: '14 rue des Tanneurs, 69007 Lyon',
      signer: 'Hélène Brun, Directrice financière',
    });
    // Invoiced before VAT, credit notes taken off; to collect: what no remittance settled, less the credit notes, with VAT.
    const net = 17_000 + 100_000 + 50_000 + 20_000 - 10_000 - 20_000;
    const figures = await statistics('?period=month', 'manager');
    expect(figures).toMatchObject({
      invoiced: { net, gross: net * 1.2, count: 4, previous: 0 },
      // The commission retained from the remittance.
      collected: { amount: 20_400, count: 1, previous: 0 },
      creditNotes: { net: 30_000, count: 2 },
      due: { amount: 120_000 + 48_000, count: 2 },
      late: { amount: 0, count: 0 },
      // No invoice typed by hand settled: a commission, retained the day it is issued, has no delay.
      delay: { days: null, count: 0 },
      creditors: [{ id: delta.creditor, name: 'Matériaux Delta', invoiced: net * 1.2, collected: 20_400, due: 168_000 }],
    });
    expect(figures.months).toHaveLength(12);
    expect(figures.months.at(-1)).toEqual({ month: figures.from, invoiced: net * 1.2, collected: 20_400 });
    // The month before: nothing was issued, but what is due is as of today.
    expect(await statistics('?period=month&back=1')).toMatchObject({ invoiced: { count: 0 }, due: { count: 2 }, creditors: [{ invoiced: 0, due: 168_000 }] });
    expect(mine.find((item) => item.id === issued)).toMatchObject({ settledOn: null, left: 120_000 });
    expect(commission.settledOn).toMatch(/^\d{4}-\d{2}-\d{2}$/u);
    for (const query of ['?period=week', '?back=-1', '?back=121', '?back=x'])
      expect((await call('director', 'GET', `/billing/statistics${query}`)).status, query).toBeGreaterThanOrEqual(400);
  });

  it('creates no commission by hand, and no invoice nor quote while the firm is between brackets: nothing is written', async () => {
    const before = await written();
    const body = { templateId: 'forfait', clientId: test.s.creditorA, lines: [{ label: 'Forfait', quantity: 1, unitPrice: 45_000 }], terms: [], draft: false };
    expect(await call('director', 'POST', '/billing', { ...body, type: 'QUOTE', templateId: 'amiable', expectedGross: 54_000 })).toMatchObject({
      status: 409,
      body: { code: 'FIRM_INCOMPLETE' },
    });
    // The commission is invoiced by its remittance only (question 298).
    for (const draft of [false, true])
      expect(await call('director', 'POST', '/billing', { ...body, type: 'INVOICE', templateId: 'commission', draft, expectedGross: 54_000 })).toMatchObject({
        status: 409,
        body: { code: 'COMMISSION_BY_REMITTANCE' },
      });
    const refused = await call('manager', 'POST', '/billing', { ...body, type: 'INVOICE', expectedGross: 54_000 });
    expect(refused).toMatchObject({ status: 409, body: { code: 'FIRM_INCOMPLETE' } });
    expect((refused.body as { missing: string[] }).missing).toEqual(expect.arrayContaining(['[SIREN]', '[N° TVA]']));
    expect((await call('director', 'POST', '/billing', { ...body, type: 'CREDIT_NOTE' })).status).toBe(422);
    expect(await written()).toEqual(before);
  });

  it('is refused by PostgreSQL itself, whatever the route let through', async () => {
    const jobs = new Database(test.database.url('jobs'));
    const staff = (
      userId: string,
      role: 'DIRECTOR' | 'COLLECTION_MANAGER' | 'CLAIMS_OFFICER' | 'DEVELOPER',
      delegations: ('TECHNICAL' | 'ADMINISTRATIVE')[] = [],
    ) => ({ kind: 'staff', userId, role, delegations }) satisfies Actor;
    const callers: [string, Database, Actor, string][] = [
      ['director', test.pool, staff(test.s.director, 'DIRECTOR'), 'object'],
      [
        'manager acting for the Director',
        test.pool,
        { ...staff(test.s.manager, 'COLLECTION_MANAGER', ['ADMINISTRATIVE']), actingFor: 'ADMINISTRATIVE' },
        'object',
      ],
      // The delegation held, but not the one acted under.
      ['manager not acting', test.pool, staff(test.s.manager, 'COLLECTION_MANAGER', ['ADMINISTRATIVE']), '42501'],
      ['manager alone', test.pool, staff(test.s.manager, 'COLLECTION_MANAGER'), '42501'],
      ['claims officer', test.pool, staff(test.s.officerA, 'CLAIMS_OFFICER'), '42501'],
      ['developer', test.pool, staff(test.s.developer, 'DEVELOPER', ['TECHNICAL']), '42501'],
      // A role and delegations the tables do not give.
      ['liar', test.pool, { ...staff(test.s.officerA, 'CLAIMS_OFFICER', ['ADMINISTRATIVE']), actingFor: 'ADMINISTRATIVE' }, '42501'],
      ['creditor', test.pool, { kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA }, '42501'],
      ['debtor', test.pool, { kind: 'debtor', debtorId: test.s.debtorA }, '42501'],
      ['worker', jobs, { kind: 'worker', job: 'email' }, '42501'],
    ];
    try {
      const readings: [string, (tx: Transaction) => Promise<{ data: unknown }[]>][] = [
        ['billing_overview', (tx) => tx.$queryRaw<{ data: unknown }[]>`SELECT app.billing_overview() AS data`],
        [
          'billing_statistics',
          (tx) => tx.$queryRaw<{ data: unknown }[]>`SELECT app.billing_statistics('2026-01-01', '2026-12-31', '2025-01-01', '2025-12-31') AS data`,
        ],
        ['credit_notes', (tx) => tx.$queryRaw<{ data: unknown }[]>`SELECT app.credit_notes() AS data`],
        ['commercial_overview', (tx) => tx.$queryRaw<{ data: unknown }[]>`SELECT app.commercial_overview() AS data`],
      ];
      for (const [name, reading] of readings)
        for (const [who, pool, actor, expected] of callers) {
          const answer = await pool
            .run(actor, async (tx) => typeof (await reading(tx))[0]?.data)
            .catch((error: unknown) => databaseCode(error) ?? String(error));
          expect(answer, `${name} for ${who}`).toBe(expected);
        }
    } finally {
      await jobs.close();
    }
  });
});

describe('an invoice typed by hand (question 298)', () => {
  const fillFirm = () =>
    rows(
      `INSERT INTO settings (key, value, updated_by) SELECT k, to_jsonb(v), $1 FROM (VALUES ('firm.cabinet.address', '10 rue de la Paix, 75002 Paris'),
         ('firm.cabinet.siren', '732829007'), ('firm.cabinet.vat', 'FR44732829007'), ('firm.cabinet.rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007')) AS x (k, v)
       ON CONFLICT (key) DO NOTHING`,
      [test.s.director],
    );
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const after = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const lines = [
    { label: 'Frais de greffe', quantity: 2, unitPrice: 1_501 },
    { label: 'Signification', quantity: 1, unitPrice: 8_967 },
  ];
  // 30.02 + 89.67 = 119.69 € before tax; VAT rounded on the total: 23.94 €.
  const gross = 11_969 + 2_394;
  const invoice = (clientId: string, change: Record<string, unknown> = {}) => ({
    type: 'INVOICE',
    templateId: 'frais',
    clientId,
    lines,
    terms: [],
    draft: false,
    expectedGross: gross,
    ...change,
  });

  beforeAll(fillFirm);

  it('is saved as a draft without a number, its author’s alone, then issued from it with the next number', async () => {
    const { creditor } = await creditorWith('Imprimerie Rivaud');
    const before = await written();
    const saved = await call('manager', 'POST', '/billing', invoice(creditor, { draft: true, expectedGross: undefined }));
    expect(saved).toMatchObject({ status: 200, body: { number: null } });
    const draftId = (saved.body as { id: string }).id;
    // Saved again: the same draft, changed.
    expect(await call('manager', 'POST', '/billing', invoice(creditor, { draft: true, draftId, templateId: 'forfait' }))).toMatchObject({
      status: 200,
      body: { id: draftId, number: null },
    });
    expect(await written()).toEqual(before);
    expect((await read('manager')).drafts).toEqual([
      {
        id: draftId,
        templateId: 'forfait',
        clientId: creditor,
        client: 'Imprimerie Rivaud',
        lines,
        amount: gross,
        updatedAt: expect.any(String),
      },
    ]);
    // Nobody else sees it, changes it or removes it.
    expect((await read('director')).drafts).toEqual([]);
    expect((await call('director', 'POST', '/billing', invoice(creditor, { draft: true, draftId }))).status).toBe(404);
    expect((await call('director', 'DELETE', `/billing/drafts/${draftId}`)).status).toBe(404);
    expect((await call('director', 'POST', '/billing', invoice(creditor, { draftId }))).status).toBe(409);

    // A total other than the one confirmed: nothing is numbered.
    expect(await call('manager', 'POST', '/billing', invoice(creditor, { draftId, expectedGross: gross + 1 }))).toMatchObject({
      status: 409,
      body: { code: 'CHANGED' },
    });
    expect(await written()).toEqual(before);
    const next = (await read('manager')).nextNumbers.INVOICE;
    const issued = await call('manager', 'POST', '/billing', invoice(creditor, { draftId }));
    expect(issued).toMatchObject({ status: 200, body: { number: next } });
    const { id } = issued.body as { id: string };
    // Issued once: the draft is gone, a retry of it is refused.
    expect((await read('manager')).drafts).toEqual([]);
    expect((await call('manager', 'POST', '/billing', invoice(creditor, { draftId }))).status).toBe(409);

    const data = await read('director');
    expect(data.documents.find((item) => item.id === id)).toMatchObject({
      number: next,
      client: 'Imprimerie Rivaud',
      subject: 'Signification · Frais de greffe (2 × 15.01 €)',
      date: today(),
      dueOn: after(today(), 30),
      amount: gross,
      left: gross,
      settleable: true,
      status: 'Émise',
      tone: 'marine',
    });
    // Each line its VAT, the last one taking what the rounding leaves: the total is that of the screen.
    expect(await rows('SELECT label, net_cents::int AS net, vat_cents::int AS vat FROM billing_lines WHERE document_id = $1 ORDER BY net_cents', [id])).toEqual(
      [
        { label: 'Frais de greffe (2 × 15.01 €)', net: 3_002, vat: 600 },
        { label: 'Signification', net: 8_967, vat: 1_794 },
      ],
    );
    expect(
      await rows('SELECT snapshot #>> $2 AS firm, snapshot #>> $3 AS client FROM billing_documents WHERE id = $1', [id, '{firm,siren}', '{client,name}']),
    ).toEqual([{ firm: '732829007', client: 'Imprimerie Rivaud' }]);
    expect(await rows("SELECT action, on_behalf_of_id FROM audit_log WHERE entity_id = $1 AND action = 'INVOICE_ISSUED'", [id])).toEqual([
      { action: 'INVOICE_ISSUED', on_behalf_of_id: test.s.director },
    ]);
  });

  it('writes the unit price of a line typed by hand with the separator chosen by the firm (14/12/2026)', async () => {
    const label = async () =>
      (
        await rows<{ label: string }>('SELECT label FROM app.invoice_lines($1::jsonb)', [
          JSON.stringify([{ label: 'Frais de greffe', quantity: 2, unit_cents: 1501 }]),
        ])
      )[0]!.label;
    expect(await label()).toBe('Frais de greffe (2 × 15.01 €)');
    await rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3)', [
      'firm.cabinet.cents',
      CENTS_SEPARATOR_OPTIONS[1],
      test.s.director,
    ]);
    try {
      expect(await label()).toBe('Frais de greffe (2 × 15,01 €)');
    } finally {
      await rows("DELETE FROM settings WHERE key = 'firm.cabinet.cents'");
    }
  });

  it('is issued by the Developer for the Director under the administrative delegation (questions 275 and 410), and by nobody else', async () => {
    const { creditor } = await creditorWith('Reliures Morel');
    const next = (await read('developer')).nextNumbers.INVOICE;
    const issued = await call('developer', 'POST', '/billing', invoice(creditor));
    expect(issued, JSON.stringify(issued.body)).toMatchObject({ status: 200, body: { number: next } });
    const { id } = issued.body as { id: string };
    expect(await rows('SELECT created_by, on_behalf_of_id FROM billing_documents WHERE id = $1', [id])).toEqual([
      { created_by: test.s.developer, on_behalf_of_id: test.s.director },
    ]);
    expect(await rows("SELECT actor_id, on_behalf_of_id FROM audit_log WHERE entity_id = $1 AND action = 'INVOICE_ISSUED'", [id])).toEqual([
      { actor_id: test.s.developer, on_behalf_of_id: test.s.director },
    ]);
    const before = await written();
    // Without the delegation, the route lets nothing through.
    expect((await call('developerAlone', 'POST', '/billing', invoice(creditor))).status).toBe(403);
    // Nor does PostgreSQL: no number of the billing without acting for the Director, nor acting with the technical delegation.
    for (const actingFor of [undefined, 'TECHNICAL'] as const) {
      const actor: Actor = {
        kind: 'staff',
        userId: test.s.developer,
        role: 'DEVELOPER',
        delegations: ['TECHNICAL', 'ADMINISTRATIVE'],
        ...(actingFor ? { actingFor } : {}),
      };
      for (const kind of ['INVOICE', 'CREDIT_NOTE', 'QUOTE', 'CONTRACT'])
        await expect(
          test.pool.run(actor, (tx) => tx.$queryRaw`SELECT * FROM app.next_number(${kind})`),
          `${actingFor} ${kind}`,
        ).rejects.toThrow(/number refused/u);
    }
    // Withdrawn by the Director: refused, though the session still names it.
    const [withdrawn] = await rows<{ granted_by: string }>(
      "UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE kind = 'ADMINISTRATIVE' AND delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL RETURNING granted_by",
    );
    try {
      expect((await call('developer', 'POST', '/billing', invoice(creditor))).status).toBe(403);
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'DEVELOPER', $1)", [withdrawn!.granted_by]);
    }
    expect(await written()).toEqual(before);
  });

  it('is marked settled once, for what is due, by cheque or transfer; a commission never is', async () => {
    const { creditor } = await creditorWith('Cartonnages Vial');
    const made = await call('director', 'POST', '/billing', invoice(creditor));
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    const { id } = made.body as { id: string };
    const settle = (as: string, change: Record<string, unknown> = {}) =>
      call(as, 'POST', `/billing/${id}/settlement`, { paidOn: today(), method: 'CHEQUE', expectedLeft: gross, ...change });
    expect((await settle('officerA')).status).toBe(403);
    expect(await settle('director', { expectedLeft: gross - 1 })).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    expect(await settle('director', { paidOn: after(today(), 1) })).toMatchObject({ status: 422 });
    expect(await settle('director', { paidOn: after(today(), -1) })).toMatchObject({ status: 422 });
    const before = await statistics('?period=month');
    expect((await settle('manager')).status).toBe(204);
    expect(await settle('director')).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    const data = await read();
    expect(data.documents.find((item) => item.id === id)).toMatchObject({ status: 'Réglée', tone: 'success', settleable: false });
    const settled = await statistics('?period=month');
    expect(settled.due).toEqual({ amount: before.due.amount - gross, count: before.due.count - 1 });
    expect(settled.collected).toMatchObject({ amount: before.collected.amount + gross, count: before.collected.count + 1 });
    expect(settled.delay).toEqual({ days: 0, count: 1 });
    expect(await rows('SELECT method::text, amount_cents::int AS amount FROM invoice_settlements WHERE invoice_id = $1', [id])).toEqual([
      { method: 'CHEQUE', amount: gross },
    ]);
    // A commission is settled by its remittance.
    const commission = data.documents.find((item) => item.status === 'Déduite du reversement')!;
    expect(commission).toMatchObject({ dueOn: null, settleable: false });
    expect(
      await call('director', 'POST', `/billing/${commission.id}/settlement`, { paidOn: today(), method: 'TRANSFER', expectedLeft: commission.amount }),
    ).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
  });

  it('is late past its due day, and no longer due once cancelled by a credit note', async () => {
    const { creditor } = await creditorWith('Transports Morel');
    const cancelled = ((await call('director', 'POST', '/billing', invoice(creditor))).body as { id: string }).id;
    // Issued 40 days ago, as `app.issue_invoice` writes it: the table is append-only.
    const [{ id: late }] = (await rows<{ id: string }>(
      `INSERT INTO billing_documents (kind, number, creditor_id, issued_on, due_on, net_cents, vat_cents, gross_cents, created_by)
       VALUES ('INVOICE', $1, $2, current_date - 40, current_date - 10, 10000, 2000, 12000, $3) RETURNING id`,
      [`FA-${year()}-${(manual += 1)}`, creditor, test.s.director],
    )) as [{ id: string }];
    await credit(cancelled, creditor, 11_969);
    const data = await read();
    expect((await statistics()).late).toEqual({ amount: 12_000, count: 1 });
    expect(data.documents.find((item) => item.id === late)).toMatchObject({ status: 'En retard', tone: 'danger', settleable: true });
    expect(data.documents.find((item) => item.id === cancelled)).toMatchObject({ status: 'Annulée par avoir', settleable: false, left: 0 });
    expect(await call('director', 'POST', `/billing/${cancelled}/settlement`, { paidOn: today(), method: 'TRANSFER', expectedLeft: 1 })).toMatchObject({
      status: 409,
    });
  });

  it('is refused to a creditor that left, and a draft is removed by its author', async () => {
    const { creditor } = await creditorWith('Ateliers Sorel');
    const saved = await call('director', 'POST', '/billing', invoice(creditor, { draft: true }));
    const { id } = saved.body as { id: string };
    expect((await call('director', 'DELETE', `/billing/drafts/${id}`)).status).toBe(204);
    expect((await call('director', 'DELETE', `/billing/drafts/${id}`)).status).toBe(404);
    // A total that bills nothing is no invoice.
    expect(
      (await call('director', 'POST', '/billing', invoice(creditor, { lines: [{ label: 'Remise', quantity: 1, unitPrice: -100 }], expectedGross: -120 })))
        .status,
    ).toBe(422);
    await rows("UPDATE creditors SET status = 'ENDED' WHERE id = $1", [creditor]);
    expect((await call('director', 'POST', '/billing', invoice(creditor))).status).toBe(404);
  });
});

describe('quotes and contracts, the answer noted by hand (question 299)', () => {
  const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' });
  const after = (day: string, days: number) => new Date(Date.parse(`${day}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  const french = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
  const lines = [
    { label: 'Frais d’ouverture de dossier', quantity: 40, unitPrice: 1_500 },
    { label: 'Commission estimée', quantity: 1, unitPrice: 960_000 },
  ];
  // 600 + 9 600 € before tax, VAT 2 040 €.
  const gross = 1_020_000 + 204_000;
  const prospect = { name: 'Boulangeries Rivaud', address: '3 place Bellecour, 69002 Lyon', siren: '512384920', signer: 'Paul Rivaud, gérant' };
  const quote = (change: Record<string, unknown> = {}) => ({
    type: 'QUOTE',
    templateId: 'amiable',
    clientId: null,
    prospect,
    lines,
    terms: [],
    draft: false,
    expectedGross: gross,
    ...change,
  });
  const terms = (start: string, term = '12 mois, reconductible') => [
    { id: 'rate', label: 'Taux de commission', value: '7,5 % HT' },
    { id: 'fee', label: 'Frais d’ouverture par dossier', value: '15 € HT' },
    { id: 'start', label: 'Date d’effet', value: french(start) },
    { id: 'term', label: 'Durée', value: term },
    { id: 'notice', label: 'Préavis de résiliation', value: '3 mois' },
    { id: 'plan', label: 'Échéancier sans accord du créancier', value: 'jusqu’à 6 mois' },
  ];
  const contract = (clientId: string | null, change: Record<string, unknown> = {}) => ({
    type: 'CONTRACT',
    templateId: 'convention',
    clientId,
    lines: [],
    terms: terms(today()),
    draft: false,
    ...change,
  });
  const decide = (as: string, id: string, decision: string, decidedOn = today()) => call(as, 'POST', `/billing/${id}/decision`, { decision, decidedOn });

  it('sends a quote to a prospect from a draft its author alone sees, then notes its acceptance once', async () => {
    const before = await written();
    const saved = await call('manager', 'POST', '/billing', quote({ draft: true, expectedGross: undefined }));
    expect(saved).toMatchObject({ status: 200, body: { number: null } });
    const draftId = (saved.body as { id: string }).id;
    expect(await written()).toEqual(before);
    expect((await read('manager')).drafts).toEqual([
      {
        id: draftId,
        type: 'QUOTE',
        templateId: 'amiable',
        clientId: null,
        client: 'Boulangeries Rivaud',
        prospect,
        lines,
        terms: [],
        amount: gross,
        updatedAt: expect.any(String),
      },
    ]);
    expect((await read('director')).drafts).toEqual([]);
    expect((await call('director', 'DELETE', `/billing/drafts/${draftId}`)).status).toBe(404);
    expect(await call('manager', 'POST', '/billing', quote({ draftId, expectedGross: gross + 1 }))).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    const next = (await read('manager')).nextNumbers.QUOTE;
    expect(next).toMatch(new RegExp(`^DE-${year()}-\\d{4}$`, 'u'));
    const issued = await call('manager', 'POST', '/billing', quote({ draftId }));
    expect(issued).toMatchObject({ status: 200, body: { number: next } });
    const { id } = issued.body as { id: string };
    expect((await read('manager')).drafts).toEqual([]);
    expect((await call('manager', 'POST', '/billing', quote({ draftId }))).status).toBe(409);

    let data = await read();
    expect(data.documents.find((item) => item.id === id)).toMatchObject({
      type: 'QUOTE',
      number: next,
      client: 'Boulangeries Rivaud',
      idLine: 'Prospect · SIREN 512 384 920',
      subject: 'Recouvrement amiable',
      date: today(),
      amount: gross,
      validUntil: after(today(), 30),
      status: 'En attente',
      tone: 'warning',
      decidable: true,
    });
    expect(data.stats.find((item) => item.label === 'Devis en attente')).toMatchObject({ tone: 'warning' });
    // Issued, it never changes, not even by the owner of the table.
    await expect(rows('UPDATE commercial_documents SET lines = $2 WHERE id = $1', [id, '[]'])).rejects.toThrow(/issued document/u);

    expect((await decide('officerA', id, 'ACCEPTED')).status).toBe(403);
    expect((await decide('director', id, 'SIGNED')).status).toBe(422);
    expect((await decide('director', id, 'ACCEPTED', after(today(), 1))).status).toBe(422);
    expect((await decide('director', id, 'ACCEPTED', after(today(), -1))).status).toBe(422);
    expect((await decide('director', id, 'ACCEPTED')).status).toBe(204);
    expect(await decide('manager', id, 'REFUSED')).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    data = await read();
    expect(data.documents.find((item) => item.id === id)).toMatchObject({ status: 'Accepté', tone: 'success', decidable: false });
    expect(
      await rows('SELECT decision, snapshot #>> $2 AS firm, snapshot #>> $3 AS client FROM commercial_documents WHERE id = $1', [
        id,
        '{firm,siren}',
        '{client,signer}',
      ]),
    ).toEqual([{ decision: 'ACCEPTED', firm: '732829007', client: 'Paul Rivaud, gérant' }]);
    expect(await rows('SELECT action, on_behalf_of_id FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at', [id])).toEqual([
      { action: 'QUOTE_ISSUED', on_behalf_of_id: test.s.director },
      { action: 'QUOTE_DECIDED', on_behalf_of_id: null },
    ]);
  });

  it('sends a contract to a creditor only, its terms read, and notes its signature', async () => {
    const { creditor } = await creditorWith('Ciments Garel');
    expect((await call('director', 'POST', '/billing', contract(null, { prospect }))).status).toBe(422);
    expect((await call('director', 'POST', '/billing', contract(creditor, { terms: terms(today(), 'douze mois') }))).status).toBe(422);
    const next = (await read()).nextNumbers.CONTRACT;
    const made = await call('director', 'POST', '/billing', contract(creditor));
    expect(made).toMatchObject({ status: 200, body: { number: next } });
    const { id } = made.body as { id: string };
    expect((await read()).documents.find((item) => item.id === id)).toMatchObject({
      type: 'CONTRACT',
      client: 'Ciments Garel',
      subject: 'Convention de recouvrement amiable',
      amount: null,
      duration: '12 mois, reconductible',
      status: 'En attente de signature',
      decidable: true,
    });
    expect((await decide('director', id, 'ACCEPTED')).status).toBe(422);
    expect((await decide('manager', id, 'SIGNED')).status).toBe(204);
    expect((await read()).documents.find((item) => item.id === id)).toMatchObject({ status: 'Signé', tone: 'success', decidable: false });

    // Without renewal, within its notice: to renew.
    const start = monthsAfter(today(), -11);
    const ending = await call('director', 'POST', '/billing', contract(creditor, { templateId: 'avenant', terms: terms(start, '12 mois, non reconductible') }));
    const ended = (ending.body as { id: string }).id;
    expect((await decide('director', ended, 'SIGNED')).status).toBe(204);
    const data = await read();
    const last = after(monthsAfter(start, 12), -1);
    expect(data.documents.find((item) => item.id === ended)).toMatchObject({
      status: 'À renouveler',
      tone: 'danger',
      duration: `12 mois, jusqu’au ${french(last)}`,
    });
    expect(data.stats.find((item) => item.label === 'Contrats')!.sub).toMatch(/^[1-9]\d* à renouveler, /u);
  });

  it('are sent by the Developer for the Director under the administrative delegation (questions 275 and 410)', async () => {
    const { creditor } = await creditorWith('Tuileries Ravel');
    const numbers = (await read('developer')).nextNumbers;
    const quoted = await call('developer', 'POST', '/billing', quote());
    expect(quoted, JSON.stringify(quoted.body)).toMatchObject({ status: 200, body: { number: numbers.QUOTE } });
    const made = await call('developer', 'POST', '/billing', contract(creditor));
    expect(made, JSON.stringify(made.body)).toMatchObject({ status: 200, body: { number: numbers.CONTRACT } });
    const ids = [quoted, made].map((answer) => (answer.body as { id: string }).id);
    expect(await rows('SELECT kind, created_by, on_behalf_of_id FROM commercial_documents WHERE id = ANY($1::uuid[]) ORDER BY kind DESC', [ids])).toEqual([
      { kind: 'QUOTE', created_by: test.s.developer, on_behalf_of_id: test.s.director },
      { kind: 'CONTRACT', created_by: test.s.developer, on_behalf_of_id: test.s.director },
    ]);
    expect((await call('developerAlone', 'POST', '/billing', quote())).status).toBe(403);
  });

  it('removes a draft of quote, and refuses a creditor that left', async () => {
    const { creditor } = await creditorWith('Menuiseries Pons');
    const saved = await call('director', 'POST', '/billing', quote({ clientId: creditor, prospect: undefined, draft: true }));
    const { id } = saved.body as { id: string };
    expect((await call('director', 'DELETE', `/billing/drafts/${id}`)).status).toBe(204);
    expect((await call('director', 'DELETE', `/billing/drafts/${id}`)).status).toBe(404);
    // Both a creditor and a prospect: whom is it for?
    expect((await call('director', 'POST', '/billing', quote({ clientId: creditor }))).status).toBe(422);
    await rows("UPDATE creditors SET status = 'ENDED' WHERE id = $1", [creditor]);
    expect((await call('director', 'POST', '/billing', contract(creditor))).status).toBe(404);
  });
});
