import { billingPdfAsked, billingPreview, creditNotesData, portalBilling } from '@legarec/contracts';
import { catalogueZones, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { createHash, randomUUID } from 'node:crypto';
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
const documents = async (owner?: string) => {
  const [creditor] = owner
    ? [{ id: owner }]
    : await rows<{ id: string }>(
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
  await rows(
    "INSERT INTO billing_lines (document_id, label, net_cents, vat_cents, gross_cents) VALUES ($1, 'Honoraires de recouvrement', 17000, 3400, 20400)",
    [invoice],
  );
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
    expect((await ask('officerA', invoice)).status).toBe(403);
    // The Developer reads the billing as the Director, in his own name (19/12/2026).
    await asked('developerAlone', invoice);
    const id = await asked('manager', invoice);
    // Written by the worker: not before.
    expect(await file('manager', id)).toMatchObject({ status: 409, body: { code: 'NOT_READY' } });
    for (const as of ['director', 'developerAlone']) expect((await file(as, id)).status, as).toBe(404);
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
      expect(await rows("SELECT actor_id, on_behalf_of_id FROM audit_log WHERE action = 'BILLING_PDF_DOWNLOADED' AND entity_id = $1", [document])).toEqual([
        { actor_id: test.s.manager, on_behalf_of_id: test.s.director },
      ]);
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

describe('printed from the templates of Paramètres › Modèles (13/12/2026)', () => {
  const template = (as: string, method: string, path: string, body?: unknown) =>
    test.call(method, `/staff/templates${path}`, { as, body, headers: { 'idempotency-key': randomUUID() } });
  /** A new version of a template of Facturation, imported, submitted, then published by the Director. */
  const publish = async (id: string, heading: string) => {
    const zones = { ...catalogueZones(TEMPLATE_CATALOGUE.find((item) => item.id === id)!), detail: heading };
    expect((await template('manager', 'POST', `/${id}/import`, { zones, fileName: `${id}.txt` })).status).toBe(204);
    expect((await template('manager', 'POST', `/${id}/submit`, { acknowledged: true })).status).toBe(204);
    expect((await template('director', 'POST', `/${id}/review`, { approved: true })).status).toBe(204);
    const [row] = await rows<{ id: string }>("SELECT id FROM template_versions WHERE template_code = $1 AND state = 'PUBLISHED'", [id]);
    return row!.id;
  };
  /** The page written for this document, as Chromium received it. */
  const printed = async (document: string) => {
    const before = worker.billingPages.length;
    const id = await asked('director', document);
    await worker.run();
    expect((await file('director', id)).status).toBe(200);
    expect(worker.billingPages.length).toBe(before + 1);
    return worker.billingPages.at(-1)!;
  };

  it('keeps the version in service at the issuance: a PDF downloaded again after a new publication is the same', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { invoice: former, creditor } = await documents();
    // Issued before any publication: the page of the catalogue, as before.
    expect(await rows('SELECT template_version_id FROM billing_documents WHERE id = $1', [former])).toEqual([{ template_version_id: null }]);
    expect(await printed(former)).toContain('<h2>Détail</h2>');

    const second = await publish('fac-com', 'Détail de la prestation forfaitaire');
    const issued = await test.call('POST', '/staff/billing', {
      as: 'director',
      body: {
        type: 'INVOICE',
        templateId: 'forfait',
        clientId: creditor,
        lines: [{ label: 'Forfait', quantity: 1, unitPrice: 45_000 }],
        terms: [],
        draft: false,
        expectedGross: 54_000,
      },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const { id: invoice } = issued.body as { id: string };
    expect(await rows('SELECT template_version_id FROM billing_documents WHERE id = $1', [invoice])).toEqual([{ template_version_id: second }]);
    const first = await printed(invoice);
    expect(first).toContain('<h2>Détail de la prestation forfaitaire</h2>');
    expect(first).toMatch(
      /<td>Forfait<\/td><td class="num">1<\/td><td class="num">450\.00\s€<\/td><td class="num">20\s%<\/td><td class="num">450\.00\s€<\/td>/u,
    );
    expect(first).not.toContain('{{');

    // A new version is published: the invoice issued before keeps its own, the next one takes the new one.
    const third = await publish('fac-com', 'Détail, version 3');
    expect(await printed(invoice)).toBe(first);
    expect(await printed(former)).toContain('<h2>Détail</h2>');
    expect(await rows('SELECT state::text FROM template_versions WHERE id = $1', [second])).toEqual([{ state: 'ARCHIVED' }]);

    // A credit note has a template of its own since 24/12/2026, whatever the invoice was printed with.
    const credit = randomUUID();
    await rows(
      `INSERT INTO billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, corrected_id, reason, scope, follow_up, created_by)
       VALUES ($1, 'CREDIT_NOTE', $2, $3, '2026-12-14', 1000, 200, 1200, $4, 'Erreur', 'PARTIAL', 'TRANSFER', $5)`,
      [credit, `AV-2026-${(number += 1)}`, creditor, invoice, test.s.director],
    );
    expect(await rows("SELECT template_version_id, snapshot ->> 'template' AS template FROM billing_documents WHERE id = $1", [credit])).toEqual([
      { template_version_id: null, template: 'avoir' },
    ]);
    const page = await printed(credit);
    expect(page).toContain('Cet avoir corrige la facture n°');
    expect(page).not.toContain('<h2>Détail, version 3</h2>');
    expect(page).toContain('Total de l’avoir TTC');
    expect(third).not.toBe(second);
  });

  it('prints the quantity and the unit price of what is issued since 26/12/2026, and a document of before unchanged', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { invoice: commission, credit, creditor } = await documents();
    const issue = async (type: 'INVOICE' | 'QUOTE', templateId: string) => {
      const answer = await test.call('POST', '/staff/billing', {
        as: 'director',
        body: {
          type,
          templateId,
          clientId: creditor,
          lines: [
            { label: 'Frais de greffe (Lyon)', quantity: 2.5, unitPrice: 1_501 },
            { label: 'Signification', quantity: 1, unitPrice: 8_967 },
          ],
          terms: [],
          draft: false,
          expectedGross: 15_264,
        },
        headers: { 'idempotency-key': randomUUID() },
      });
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return (answer.body as { id: string }).id;
    };
    const HEADS = '<th>Désignation</th><th class="num">Qté</th><th class="num">PU HT</th><th class="num">TVA</th><th class="num">Total HT</th>';
    const FORMER = '<th>Désignation</th><th class="num">Montant HT</th><th class="num">TVA</th><th class="num">Montant TTC</th>';
    const row = (...cells: string[]) => new RegExp(cells.map((cell, at) => `<td${at === 0 ? '' : ' class="num"'}>${cell}</td>`).join(''), 'u');

    const invoice = await issue('INVOICE', 'forfait');
    const quote = await issue('QUOTE', 'amiable');
    for (const id of [invoice, quote]) {
      const page = await printed(id);
      expect(page).toContain(HEADS);
      expect(page).toMatch(row('Frais de greffe \\(Lyon\\)', '2,5', '15\\.01\\s€', '20\\s%', '37\\.53\\s€'));
      expect(page).toMatch(row('Signification', '1', '89\\.67\\s€', '20\\s%', '89\\.67\\s€'));
      // In the order typed.
      expect(page.indexOf('Frais de greffe')).toBeLessThan(page.indexOf('Signification'));
    }
    // The label of the screens and of the credit notes keeps the quantity.
    expect(
      await rows('SELECT label, designation, quantity::float AS quantity, unit_cents::int AS unit FROM billing_lines WHERE document_id = $1 ORDER BY line_no', [
        invoice,
      ]),
    ).toEqual([
      { label: 'Frais de greffe (Lyon) (2,5 × 15.01 €)', designation: 'Frais de greffe (Lyon)', quantity: 2.5, unit: 1_501 },
      { label: 'Signification', designation: 'Signification', quantity: 1, unit: 8_967 },
    ]);
    // Nothing typed for a commission: one, at its amount, as the screen shows it.
    expect(await printed(commission)).toMatch(row('Honoraires de recouvrement', '1', '170\\.00\\s€', '20\\s%', '170\\.00\\s€'));
    await rows("INSERT INTO billing_lines (document_id, label, net_cents, vat_cents, gross_cents) VALUES ($1, 'Honoraires de recouvrement', 1000, 200, 1200)", [
      credit,
    ]);
    expect(await printed(credit)).toMatch(row('Honoraires de recouvrement', '1', '10\\.00\\s€', '20\\s%', '10\\.00\\s€'));

    // Its e-mail in its frame, kept at the issuance: the one of the day for a commission that kept no firm.
    // The phone comes first until 30/12/2026, the e-mail since (models of 29/12/2026): the day the test runs chooses.
    const EMAIL = /01 87 88 02 98 · administratif@legarec\.fr|administratif@legarec\.fr · 01 87 88 02 98/u;
    for (const id of [invoice, quote, commission]) expect(await printed(id)).toMatch(EMAIL);
    await setFirm('billingEmail', 'nouvelle@cabinet.example');
    for (const id of [invoice, quote]) expect(await printed(id)).toMatch(EMAIL);
    expect(await printed(commission)).toContain('nouvelle@cabinet.example');

    // Issued before the migration: the label, the columns and the mentions of its day.
    const old = randomUUID();
    await rows(
      `INSERT INTO billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, quantity_columns, created_by)
       VALUES ($1, 'INVOICE', $2, $3, '2026-12-20', 17000, 3400, 20400, false, $4)`,
      [old, `FA-2026-${(number += 1)}`, creditor, test.s.director],
    );
    await rows(
      "INSERT INTO billing_lines (document_id, label, net_cents, vat_cents, gross_cents) VALUES ($1, 'Honoraires de recouvrement', 17000, 3400, 20400)",
      [old],
    );
    const former = await printed(old);
    expect(former).toContain(FORMER);
    expect(former).toMatch(row('Honoraires de recouvrement', '170\\.00\\s€', '34\\.00\\s€', '204\\.00\\s€'));
    expect(former).not.toContain('nouvelle@cabinet.example');
    await rows("DELETE FROM settings WHERE key = 'firm.cabinet.billingEmail'");
    // An issued quote never changes, even for the owner of the database: the trigger is set aside for this test alone.
    await rows('ALTER TABLE commercial_documents DISABLE TRIGGER keep_issued');
    try {
      await rows('UPDATE commercial_documents SET quantity_columns = false WHERE id = $1', [quote]);
    } finally {
      await rows('ALTER TABLE commercial_documents ENABLE TRIGGER keep_issued');
    }
    const formerQuote = await printed(quote);
    expect(formerQuote).toContain(FORMER);
    expect(formerQuote).toMatch(row('Frais de greffe \\(Lyon\\) \\(2,5 × 15\\.01 €\\)', '37\\.53\\s€', '7\\.51\\s€', '45\\.04\\s€'));
  });

  it('previews, before it is issued, the very page the PDF then prints; nothing is kept (27/12/2026)', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { creditor } = await documents();
    const year = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Paris' }).slice(0, 4);
    const send = (as: string, path: string, body: unknown) => test.call('POST', `/staff${path}`, { as, body, headers: { 'idempotency-key': randomUUID() } });
    const seen = async (path: string, body: unknown) => {
      const answer = await send('director', `${path}/preview`, body);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return billingPreview.parse(answer.body);
    };
    const issued = async (path: string, body: unknown) => {
      const answer = await send('director', path, body);
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      return answer.body as { id: string; number: string };
    };
    const counts = 'SELECT (SELECT count(*) FROM billing_documents)::int + (SELECT count(*) FROM commercial_documents)::int AS count';
    // Rounded line by line, the last one takes the difference: 0.33 €, 0.33 € and 0.33 € before tax.
    const lines = [1, 2, 3].map((line) => ({ label: `Prestation ${line}`, quantity: 1, unitPrice: 33 }));
    const typed = [{ label: 'Frais de greffe', quantity: 2.5, unitPrice: 1_501 }, ...lines];
    // 37.53 + 3 × 0.33 = 38.52 € before tax, 7.70 € of tax.
    const gross = 3_852 + 770;
    const invoice = { type: 'INVOICE', templateId: 'forfait', clientId: creditor, lines: typed, terms: [] };
    const quote = {
      type: 'QUOTE',
      templateId: 'amiable',
      clientId: null,
      prospect: { name: 'Boulangeries Rivaud', address: '3 place Bellecour, 69002 Lyon', siren: '512384920', signer: 'Paul Rivaud, gérant' },
      lines: typed,
      terms: [],
    };
    const contract = {
      type: 'CONTRACT',
      templateId: 'convention',
      clientId: creditor,
      lines: [],
      terms: [
        { id: 'rate', label: 'Taux de commission', value: '7,5 % HT' },
        { id: 'fee', label: 'Frais d’ouverture par dossier', value: '15 € HT' },
        { id: 'start', label: 'Date d’effet', value: '01/01/2027' },
        { id: 'term', label: 'Durée', value: '12 mois, reconductible' },
        { id: 'notice', label: 'Préavis de résiliation', value: '3 mois' },
        { id: 'plan', label: 'Échéancier sans accord du créancier', value: 'jusqu’à 6 mois' },
      ],
    };
    let first = '';
    for (const [body, series] of [
      [invoice, 'FA'],
      [quote, 'DE'],
      [contract, 'CT'],
    ] as const) {
      const provisional = `${series}-${year}-9999`;
      const before = await rows(counts);
      const preview = await seen('/billing', { ...body, number: provisional });
      expect(preview.missing, series).toEqual([]);
      expect(await rows(counts), series).toEqual(before);
      const made = await issued('/billing', { ...body, draft: false, ...(series === 'CT' ? {} : { expectedGross: gross }) });
      first ||= made.id;
      // The number alone was provisional.
      expect(preview.html.replaceAll(provisional, made.number), series).toBe(await printed(made.id));
    }
    // A credit note on that invoice, on its costs: the lines come in no fixed order.
    const [corrected] = creditNotesData
      .parse((await test.call('GET', '/staff/credit-notes', { as: 'director' })).body)
      .invoices.filter((item) => item.id === first);
    const costs = corrected!.lines.find((line) => line.label.startsWith('Frais de greffe'))!;
    const credit = {
      invoiceId: first,
      scope: 'PARTIAL',
      lines: [{ lineId: costs.id, net: 1_000 }],
      reason: 'Erreur de quantité',
      followUp: 'DEDUCTED',
    };
    const preview = await seen('/credit-notes', { ...credit, number: `AV-${year}-9999` });
    const made = await issued('/credit-notes', { ...credit, expectedLeft: corrected!.left, draftId: null });
    expect(preview.html.replaceAll(`AV-${year}-9999`, made.number)).toBe(await printed(made.id));
  });

  it('previews for those who issue alone, a line still empty included, and says what the firm has to fill in', async () => {
    const { creditor } = await documents();
    const send = (as: string, change: Record<string, unknown> = {}) =>
      test.call('POST', '/staff/billing/preview', {
        as,
        body: { type: 'INVOICE', templateId: 'forfait', clientId: creditor, lines: [{ label: '', quantity: 1, unitPrice: 0 }], terms: [], ...change },
        headers: { 'idempotency-key': randomUUID() },
      });
    expect((await send('officerA')).status).toBe(403);
    expect((await send('director', { clientId: randomUUID() })).status).toBe(404);
    // A template of the firm withdrawn since, or never published.
    expect((await send('director', { templateId: 'perso-0123456789ab' })).status).toBe(409);
    await setFirm('lateRate', '[TAUX DES PÉNALITÉS]');
    await setFirm('address', '');
    try {
      const answer = await send('director');
      expect(answer.status, JSON.stringify(answer.body)).toBe(200);
      expect(billingPreview.parse(answer.body).missing).toEqual(['address', 'lateRate']);
    } finally {
      for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    }
    const unknown = { invoiceId: randomUUID(), scope: 'TOTAL', lines: [], reason: '', followUp: null };
    for (const [as, status] of [
      ['officerA', 403],
      ['director', 404],
    ] as const)
      expect((await test.call('POST', '/staff/credit-notes/preview', { as, body: unknown, headers: { 'idempotency-key': randomUUID() } })).status, as).toBe(
        status,
      );
  });

  it('keeps the version of a quote or a contract too, and never lets it be changed', async () => {
    const { creditor } = await documents();
    const quoteVersion = await publish('dev-amiable', 'Détail de notre proposition');
    const quote = await test.call('POST', '/staff/billing', {
      as: 'director',
      body: {
        type: 'QUOTE',
        templateId: 'amiable',
        clientId: creditor,
        lines: [{ label: 'Ouverture', quantity: 1, unitPrice: 1_500 }],
        terms: [],
        draft: false,
        expectedGross: 1_800,
      },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(quote.status, JSON.stringify(quote.body)).toBe(200);
    const { id } = quote.body as { id: string };
    expect(await rows('SELECT template_version_id FROM commercial_documents WHERE id = $1', [id])).toEqual([{ template_version_id: quoteVersion }]);
    const page = await printed(id);
    expect(page).toContain('<h2>Détail de notre proposition</h2>');
    expect(page).toContain('Bon pour accord, pour le client');
    // Written once, at the issuance: the functions of the billing cannot change it.
    const database = new Database(test.database.url('app'));
    const director = { kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] } as const;
    try {
      await expect(database.run(director, (tx) => tx.$executeRaw`UPDATE commercial_documents SET template_version_id = NULL`)).rejects.toThrow(
        /permission denied/u,
      );
      await expect(database.run(director, (tx) => tx.$executeRaw`UPDATE billing_documents SET template_version_id = NULL`)).rejects.toThrow(
        /permission denied/u,
      );
    } finally {
      await database.close();
    }
  });
});

describe('the PDF of a document issued before the end of Handlebars (question 458)', () => {
  it('is rendered once with its Handlebars, kept with its sha256, then read again byte for byte, never rendered again', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { invoice } = await documents();
    // As the migration notes every document issued before it.
    await rows('INSERT INTO frozen_billing_pdfs (billing_document_id) VALUES ($1)', [invoice]);
    const before = worker.billingPages.length;
    const download = async () => {
      const id = await asked('director', invoice);
      await worker.run();
      const answer = await file('director', id);
      expect(answer.status).toBe(200);
      return Buffer.from(answer.body as Uint8Array);
    };
    const first = await download();
    // Rendered by the Handlebars of then: its comment and its `<h2>` as written by the catalogue of 13/12/2026.
    expect(worker.billingPages.length).toBe(before + 1);
    expect(worker.billingPages.at(-1)).toContain('<h2>Détail</h2>');
    const [kept] = await rows<{ storage_key: string; sha256: string; size: number }>(
      'SELECT storage_key, sha256, size FROM frozen_billing_pdfs WHERE billing_document_id = $1',
      [invoice],
    );
    expect(kept).toMatchObject({ sha256: createHash('sha256').update(first).digest('hex'), size: first.length });
    expect(await rows("SELECT count(*)::int AS count FROM audit_log WHERE action = 'BILLING_PDF_FROZEN' AND entity_id = $1", [invoice])).toEqual([
      { count: 1 },
    ]);
    // A reprint, even after a value of the firm changed: the same bytes, without Chromium.
    await setFirm('phone', '01 00 00 00 00');
    const again = await download();
    expect(worker.billingPages.length).toBe(before + 1);
    expect(again.equals(first)).toBe(true);
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
  });

  it('cannot be written nor read by the team: the worker alone keeps it', async () => {
    const database = new Database(test.database.url('app'));
    const director = { kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] } as const;
    try {
      await expect(database.run(director, (tx) => tx.$queryRaw`SELECT * FROM frozen_billing_pdfs`)).rejects.toThrow(/permission denied/u);
      await expect(database.run(director, (tx) => tx.$queryRaw`SELECT * FROM app.frozen_billing_pdf(gen_random_uuid(), NULL)`)).rejects.toThrow(
        /permission denied/u,
      );
    } finally {
      await database.close();
    }
  });
});

describe('« Factures et avoirs » of the portal (lot S)', () => {
  const portal = (as: string, method: string, path: string) =>
    test.call(method, `/partner/portal${path}`, { as, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });

  it('lists its own invoices and credit notes alone, each in PDF for itself alone, its download audited', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { invoice, credit } = await documents(test.s.creditorA);
    const listed = async (as: string) => portalBilling.parse((await portal(as, 'GET', '/billing')).body).items.map((item) => item.id);
    expect(await listed('partnerA')).toEqual(expect.arrayContaining([invoice, credit]));
    const items = portalBilling.parse((await portal('partnerA', 'GET', '/billing')).body).items;
    expect(items.find((item) => item.id === credit)).toMatchObject({ kind: 'CREDIT_NOTE', gross: 1_200, corrects: expect.stringMatching(/^FA-/u) });
    // Another creditor reads nothing of it, not even that it exists.
    expect(await listed('partnerB')).not.toContain(invoice);
    expect((await portal('partnerB', 'POST', `/billing/${invoice}/pdf`)).status).toBe(404);
    const answer = await portal('partnerA', 'POST', `/billing/${credit}/pdf`);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    const id = billingPdfAsked.parse(answer.body).id;
    expect((await portal('partnerA', 'GET', `/billing/pdfs/${id}/file`)).status).toBe(409);
    await worker.run();
    // Read by whoever asked alone: neither the other creditor nor the team.
    expect((await portal('partnerB', 'GET', `/billing/pdfs/${id}/file`)).status).toBe(404);
    expect((await file('director', id)).status).toBe(404);
    const pdf = await portal('partnerA', 'GET', `/billing/pdfs/${id}/file`);
    expect(pdf.status, JSON.stringify(pdf.status === 200 ? '' : pdf.body)).toBe(200);
    expect(pdf.headers.get('content-disposition')).toMatch(/^attachment; filename="avoir-AV-\d{4}-\d+\.pdf"$/u);
    expect(
      Buffer.from(pdf.body as Uint8Array)
        .subarray(0, 5)
        .toString(),
    ).toBe('%PDF-');
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'BILLING_PDF_DOWNLOADED' AND entity_id = $1", [credit])).toEqual([
      { actor_id: test.s.partnerA },
    ]);
  });

  it('cannot be asked by a creditor for a document of another, even by writing the row itself', async () => {
    const { invoice } = await documents();
    const database = new Database(test.database.url('app'));
    const partner = { kind: 'partner', userId: test.s.partnerA, creditorId: test.s.creditorA } as const;
    try {
      await expect(
        database.run(partner, (tx) => tx.$executeRaw`INSERT INTO billing_pdfs (requested_by, document_id) VALUES (${test.s.partnerA}::uuid, ${invoice}::uuid)`),
      ).rejects.toThrow(/row-level security/u);
    } finally {
      await database.close();
    }
  });
});

describe('« Envoyer » an invoice or a credit note to its creditor (V3)', () => {
  const send = (as: string, body: Record<string, unknown>) =>
    test.call('POST', '/staff/emails/messages', {
      as,
      body: { subject: 'Votre avoir', paragraphs: ['Bonjour,', 'Veuillez trouver notre avoir.'], caseId: null, statement: false, ...body },
      headers: { 'idempotency-key': randomUUID() },
    });

  it('goes from the mailbox of its author to a contact of the creditor alone, with its PDF under a neutral name', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { invoice, credit, creditor } = await documents();
    await rows("INSERT INTO creditor_contacts (creditor_id, name, email, is_main) VALUES ($1, 'Service comptable', 'compta@imprimerie.example', true)", [
      creditor,
    ]);
    // The Director has their mailbox at OVH, made from the screen.
    await rows("UPDATE users SET email = 'direction@legarec.fr' WHERE id = $1", [test.s.director]);
    const made = await test.call('POST', '/staff/mailboxes', {
      as: 'director',
      body: { local: 'direction', holderId: test.s.director, sizeMb: 5000 },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    await worker.run();
    await worker.run();
    // Whom it may go to: the contacts of its creditor, for those who read the billing.
    expect((await test.call('GET', `/staff/billing/${credit}/recipients`, { as: 'director' })).body).toMatchObject({
      fileName: expect.stringMatching(/^avoir-AV-\d{4}-\d+\.pdf$/u),
      contacts: [{ name: 'Service comptable', email: 'compta@imprimerie.example', main: true }],
    });
    expect((await test.call('GET', `/staff/billing/${credit}/recipients`, { as: 'officerA' })).status).toBe(403);
    // Never to another address, nor from a case, nor by those who do not read the billing.
    expect((await send('director', { to: 'tiers@exemple.test', documentId: credit })).body).toMatchObject({ code: 'NOT_A_CONTACT' });
    expect((await send('director', { to: 'compta@imprimerie.example', documentId: credit, caseId: test.s.cases.ofA })).status).toBe(422);
    expect((await send('director', { to: 'compta@imprimerie.example', documentId: randomUUID() })).status).toBe(404);
    expect((await send('officerA', { to: 'compta@imprimerie.example', documentId: credit })).status).toBe(403);
    expect((await send('director', { to: 'compta@imprimerie.example', documentId: credit })).status).toBe(204);
    expect((await send('director', { to: 'compta@imprimerie.example', subject: 'Votre facture', documentId: invoice })).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.slice(-2);
    expect(sent.map((item) => [item.address, item.mail.to, item.mail.attachments?.map((file) => file.filename.replace(/\d/gu, '0'))])).toEqual([
      ['direction@legarec.fr', 'compta@imprimerie.example', ['avoir-AV-0000-0000.pdf']],
      ['direction@legarec.fr', 'compta@imprimerie.example', ['facture-FA-0000-0000.pdf']],
    ]);
    expect(sent[0]!.mail.attachments![0]!.content.subarray(0, 5).toString()).toBe('%PDF-');
    // A value of the firm between brackets: it does not leave without its PDF.
    await setFirm('lateRate', '[TAUX DES PÉNALITÉS]');
    try {
      const before = worker.mailServer.sent.length;
      expect((await send('director', { to: 'compta@imprimerie.example', subject: 'Facture en attente', documentId: invoice })).status).toBe(204);
      await worker.run();
      expect(worker.mailServer.sent.length).toBe(before);
      expect(await rows("SELECT state, error_code FROM exchanges WHERE subject = 'Facture en attente'")).toEqual([
        { state: 'FAILED', error_code: 'FIRM_INCOMPLETE' },
      ]);
    } finally {
      await setFirm('lateRate', FIRM.lateRate);
    }
  });
});

describe('« PDF » and « Envoyer » of a quote or a contract (question 300)', () => {
  const issue = async (body: Record<string, unknown>) => {
    const made = await test.call('POST', '/staff/billing', {
      as: 'director',
      body: { lines: [], terms: [], draft: false, ...body },
      headers: { 'idempotency-key': randomUUID() },
    });
    expect(made.status, JSON.stringify(made.body)).toBe(200);
    return made.body as { id: string; number: string };
  };
  const terms = [
    { id: 'rate', label: 'Taux de commission', value: '8 % HT' },
    { id: 'fee', label: 'Frais d’ouverture par dossier', value: '15 € HT' },
    { id: 'start', label: 'Date d’effet', value: '01/01/2027' },
    { id: 'term', label: 'Durée', value: '12 mois, reconductible' },
    { id: 'notice', label: 'Préavis de résiliation', value: '3 mois' },
    { id: 'plan', label: 'Échéancier sans accord du créancier', value: 'jusqu’à 6 mois' },
  ];
  const send = (body: Record<string, unknown>) =>
    test.call('POST', '/staff/emails/messages', {
      as: 'director',
      body: { subject: 'Notre proposition', paragraphs: ['Bonjour,', 'Veuillez trouver notre proposition.'], caseId: null, statement: false, ...body },
      headers: { 'idempotency-key': randomUUID() },
    });

  it('writes their PDF for whoever asked, and sends them to a contact of the creditor; a prospect gets the PDF alone', async () => {
    for (const [field, value] of Object.entries(FIRM)) await setFirm(field, value);
    const { creditor } = await documents();
    await rows("INSERT INTO creditor_contacts (creditor_id, name, email, is_main) VALUES ($1, 'Direction', 'direction@client.example', true)", [creditor]);
    const quote = await issue({
      type: 'QUOTE',
      templateId: 'amiable',
      clientId: creditor,
      lines: [{ label: 'Frais d’ouverture de dossier', quantity: 10, unitPrice: 1_500 }],
      expectedGross: 18_000,
    });
    const contract = await issue({ type: 'CONTRACT', templateId: 'convention', clientId: creditor, terms });
    const prospect = await issue({
      type: 'QUOTE',
      templateId: 'audit',
      clientId: null,
      prospect: { name: 'Cliniques Saône', address: '1 quai Saint-Antoine, 69002 Lyon', siren: null, signer: '' },
      lines: [{ label: 'Audit de portefeuille', quantity: 1, unitPrice: 120_000 }],
      expectedGross: 144_000,
    });
    for (const [document, name] of [
      [quote.id, `devis-${quote.number}.pdf`],
      [contract.id, `contrat-${contract.number}.pdf`],
      [prospect.id, `devis-${prospect.number}.pdf`],
    ] as const) {
      expect((await ask('officerA', document)).status).toBe(403);
      const id = await asked('manager', document);
      await worker.run();
      const answer = await file('manager', id);
      expect(answer.status, JSON.stringify(answer.status === 200 ? '' : answer.body)).toBe(200);
      expect(answer.headers.get('content-disposition')).toBe(`attachment; filename="${name}"`);
      expect(
        Buffer.from(answer.body as Uint8Array)
          .subarray(0, 5)
          .toString(),
      ).toBe('%PDF-');
      expect(await rows("SELECT entity_type FROM audit_log WHERE action = 'BILLING_PDF_DOWNLOADED' AND entity_id = $1", [document])).toEqual([
        { entity_type: 'commercial_document' },
      ]);
    }
    // A creditor never reaches them through its own portal.
    expect((await test.call('POST', `/partner/portal/billing/${quote.id}/pdf`, { as: 'partnerA', headers: { 'idempotency-key': randomUUID() } })).status).toBe(
      404,
    );

    expect((await test.call('GET', `/staff/billing/${contract.id}/recipients`, { as: 'director' })).body).toEqual({
      number: contract.number,
      fileName: `contrat-${contract.number}.pdf`,
      contacts: [{ name: 'Direction', email: 'direction@client.example', main: true }],
    });
    expect((await test.call('GET', `/staff/billing/${prospect.id}/recipients`, { as: 'director' })).body).toMatchObject({ contacts: [] });
    expect((await send({ to: 'direction@client.example', documentId: prospect.id })).status).toBe(404);
    expect((await send({ to: 'tiers@exemple.test', documentId: quote.id })).body).toMatchObject({ code: 'NOT_A_CONTACT' });
    expect((await send({ to: 'direction@client.example', documentId: quote.id })).status).toBe(204);
    expect((await send({ to: 'direction@client.example', subject: 'Notre convention', documentId: contract.id })).status).toBe(204);
    await worker.run();
    const sent = worker.mailServer.sent.slice(-2);
    expect(sent.map((item) => [item.mail.to, item.mail.attachments?.map((one) => one.filename)])).toEqual([
      ['direction@client.example', [`devis-${quote.number}.pdf`]],
      ['direction@client.example', [`contrat-${contract.number}.pdf`]],
    ]);
  });
});

describe('the page of the PDF', () => {
  const print: BillingPrint = {
    id: 'x',
    kind: 'INVOICE',
    number: 'FA-2026-0012',
    issuedOn: '2026-11-15',
    dueOn: null,
    net: 17_000,
    vat: 3_400,
    gross: 20_400,
    reason: null,
    followUp: null,
    snapshot: null,
    client: {
      name: 'Imprimerie',
      legalName: 'Imprimerie SAS',
      address: '3 quai Rambaud',
      postalCode: '69002',
      city: 'Lyon',
      siren: '401999001',
      vatNumber: null,
    },
    corrected: null,
    settledOn: '2026-11-15',
    settledBy: null,
    coversUntil: '2026-11-14',
    lines: [{ label: 'Honoraires de recouvrement', net: 17_000, vat: 3_400, gross: 20_400 }],
    template: null,
  };

  it('prints an invoice with the mentions of the firm and the rate its lines were taxed at', () => {
    const view = billingView(print, FIRM);
    expect(view.document).toEqual({ title: 'Facture', number: 'FA-2026-0012', issuedOn: '15/11/2026' });
    expect(view.client).toEqual({ legalName: 'Imprimerie SAS', address: ['3 quai Rambaud', '69002 Lyon'], siren: '401 999 001', vatNumber: '' });
    expect(view.totals.vatRate).toBe('20 %');
    expect(view.coversUntil).toBe('14/11/2026');
    expect(view.notes).toEqual(['Facture réglée le 15/11/2026 par déduction du reversement.']);
    expect(view.credit).toBe(false);
    // « Net à payer TTC » of the cabinet's model of invoice (06/12/2026).
    expect(view.totals.label).toBe('Net à payer TTC');
    expect(view.terms).toContain('Pénalités de retard : trois fois le taux d’intérêt légal.');
    expect(view.identity).toBe('LEGAREC, SAS au capital de 10 000 €. RCS Paris 732 829 007');
  });

  it('prints an invoice of commission with the firm and the client kept at the validation, or those of the day without (question 249)', () => {
    const kept = billingView(
      { ...print, snapshot: { firm: { name: 'LEGAREC (ancien nom)' }, client: { ...print.client, legalName: 'Imprimerie ancienne SAS' } } },
      FIRM,
    );
    expect(kept.firm.name).toBe('LEGAREC (ancien nom)');
    expect(kept.firm.phone).toBe(FIRM.phone);
    expect(kept.client.legalName).toBe('Imprimerie ancienne SAS');
    expect(billingView({ ...print, snapshot: { client: { ...print.client, legalName: 'Imprimerie ancienne SAS' } } }, FIRM).firm.name).toBe(FIRM.name);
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
    expect(view.credit).toBe(true);
    expect(view.terms).toBe('');
  });

  it('prints an invoice typed by hand with its due day, how it was settled, and the firm kept at its issuance', () => {
    const typed = {
      ...print,
      number: 'FA-2026-0013',
      dueOn: '2026-12-15',
      coversUntil: null,
      settledOn: null,
      snapshot: { firm: { name: 'LEGAREC (ancien nom)' }, client: { ...print.client, legalName: 'Imprimerie ancienne SAS' } },
      lines: [{ label: 'Frais de greffe (2 × 15.00 €)', net: 3_000, vat: 600, gross: 3_600 }],
    };
    const view = billingView(typed, FIRM);
    expect(view.firm.name).toBe('LEGAREC (ancien nom)');
    expect(view.client.legalName).toBe('Imprimerie ancienne SAS');
    expect(view.coversUntil).toBe('');
    expect(view.dueOn).toBe('15/12/2026');
    expect(view.notes).toEqual(['Échéance : 15/12/2026.']);
    expect(view.terms).toMatch(/^Paiement à 30 jours, par virement ou par chèque\. /u);
    expect(billingView({ ...typed, settledOn: '2026-12-02', settledBy: 'CHEQUE' }, FIRM).notes).toEqual([
      'Échéance : 15/12/2026.',
      'Facture réglée le 02/12/2026 par chèque.',
    ]);
  });
});
