import { billingData, creditNotesData, templateCreated, templateDetail, templateRender, templatesData, type CustomTemplateKind } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { billingPage, readBillingPrint, type Firm } from '../remittances/billing-pdf.jobs';
import { readCommercialPrint } from '../remittances/commercial-pdf';
import { PDF_TEMPLATES_DIR, TemplateEngine } from './engine';

// The templates of invoice, quote, contract and credit note the firm added before it kept one of each (24/12/2026): none is
// added any more, those that exist still write and print what they did.
let test: TestApp;
const engine = new TemplateEngine(PDF_TEMPLATES_DIR);
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const detail = async (id: string) => templateDetail.parse((await call('manager', 'GET', `/templates/${id}`)).body);
const listed = async (id: string) => templatesData.parse((await call('officerA', 'GET', '/templates')).body).items.find((item) => item.id === id);
const BILLING_KINDS: readonly string[] = ['INVOICE', 'QUOTE', 'CONTRACT', 'CREDIT_NOTE'];
const add = async (name: string, kind: CustomTemplateKind) => {
  if (BILLING_KINDS.includes(kind)) {
    const code = `perso-${randomUUID().replaceAll('-', '').slice(0, 12)}`;
    await rows('INSERT INTO custom_templates (code, name, kind, created_by) VALUES ($1, $2, $3, $4)', [code, name, kind, test.s.manager]);
    return code;
  }
  const answer = await call('manager', 'POST', '/templates', { name, kind });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return templateCreated.parse(answer.body).id;
};
/** Its first words, or others, submitted then published by the Director. */
const publish = async (id: string, change: Record<string, string> = {}) => {
  const zones = { ...Object.fromEntries((await detail(id)).zones.map((zone) => [zone.name, zone.text])), ...change };
  expect((await call('manager', 'POST', `/templates/${id}/import`, { zones, fileName: 'modele.txt' })).status).toBe(204);
  expect((await detail(id)).pending?.checks.filter((check) => check.level === 'ERROR')).toEqual([]);
  expect((await call('manager', 'POST', `/templates/${id}/submit`, { acknowledged: true })).status).toBe(204);
  expect((await call('director', 'POST', `/templates/${id}/review`, { approved: true })).status).toBe(204);
};
const line = { label: 'Formation des équipes', quantity: 1, unitPrice: 50_000 };
const terms = [
  ['rate', '8 % HT'],
  ['fee', '15 € HT'],
  ['start', '01/01/2027'],
  ['term', '12 mois, reconductible'],
  ['notice', '3 mois'],
  ['plan', 'jusqu’à 6 mois'],
].map(([id, value]) => ({ id: id!, label: id!, value: value! }));
const write = (type: 'INVOICE' | 'QUOTE' | 'CONTRACT', templateId: string, more: object = {}) =>
  call('director', 'POST', '/billing', {
    type,
    templateId,
    clientId: test.s.creditorA,
    lines: type === 'CONTRACT' ? [] : [line],
    terms: type === 'CONTRACT' ? terms : [],
    draft: false,
    ...(type === 'CONTRACT' ? {} : { expectedGross: 60_000 }),
    ...more,
  });
const FIRM: Firm = {
  name: 'LEGAREC',
  address: '10 rue de la Paix',
  phone: '01 02 03 04 05',
  siren: '732829007',
  vat: 'FR44732829007',
  rcs: 'RCS Paris',
  legalForm: 'SAS',
  lateRate: '12 %',
};
/** The document as its PDF prints it. */
const printed = async (id: string, commercial = false) =>
  test.pool.run({ kind: 'staff', userId: test.s.director, role: 'DIRECTOR', delegations: [] }, async (tx) => {
    const read = commercial ? { offer: (await readCommercialPrint(tx, id))! } : { print: await readBillingPrint(tx, id) };
    return billingPage(engine, read, FIRM);
  });

beforeAll(async () => {
  test = await startApp();
  await rows(
    `INSERT INTO settings (key, value, updated_by) SELECT k, to_jsonb(v), $1 FROM (VALUES ('firm.cabinet.address', '10 rue de la Paix, 75002 Paris'),
       ('firm.cabinet.siren', '732829007'), ('firm.cabinet.vat', 'FR44732829007'), ('firm.cabinet.rcs', 'SAS au capital de 10 000 €, RCS Paris 732 829 007')) AS x (k, v)
     ON CONFLICT (key) DO NOTHING`,
    [test.s.director],
  );
});
afterAll(() => test.stop());

describe('templates of Facturation added by the firm', () => {
  it('are no longer added: one template of each kind, those of Legarec', async () => {
    for (const kind of BILLING_KINDS) expect((await call('director', 'POST', '/templates', { name: `Essai ${kind}`, kind })).status, kind).toBe(422);
    const { items } = templatesData.parse((await call('officerA', 'GET', '/templates')).body);
    expect(items.filter((item) => item.category === 'BILLING').map((item) => [item.id, item.billing])).toEqual([
      ['fac-com', 'INVOICE'],
      ['dev-amiable', 'QUOTE'],
      ['con-convention', 'CONTRACT'],
      ['avoir', 'CREDIT_NOTE'],
    ]);
  });

  it('start from complete words, are drawn as what they write, and are not offered before a version is published', async () => {
    for (const [kind, channel, billing, title] of [
      ['INVOICE', 'Facture', 'INVOICE', 'Facture'],
      ['QUOTE', 'Devis', 'QUOTE', 'Devis'],
      ['CONTRACT', 'Contrat', 'CONTRACT', 'Contrat'],
      ['CREDIT_NOTE', 'Avoir', 'CREDIT_NOTE', 'Avoir'],
    ] as const) {
      const id = await add(`Essai ${channel}`, kind);
      expect(await listed(id), kind).toMatchObject({ channel, category: 'BILLING', billing, ready: false, custom: true });
      const shown = await detail(id);
      expect(
        shown.zones.every((zone) => zone.text.trim() !== '' && !zone.text.includes('[')),
        kind,
      ).toBe(true);
      const { html, incomplete } = templateRender.parse((await call('officerA', 'GET', `/templates/${id}/render`)).body);
      expect(html, kind).toContain(`<title>${title} n° `);
      expect(incomplete, kind).toBe(html.includes('['));
      await publish(id);
      expect(await listed(id), kind).toMatchObject({ ready: true });
    }
    const registered = await add('Dernier avis', 'REGISTERED_LETTER');
    expect(await listed(registered)).toMatchObject({ channel: 'LRAR', category: 'COLLECTION', billing: null });
    expect(await detail(registered)).toMatchObject({ kind: 'LETTER', registered: true });
    expect(templateRender.parse((await call('officerA', 'GET', `/templates/${registered}/render`)).body).html).toContain(
      'Lettre recommandée avec accusé de réception',
    );
    expect(await listed('fac-com')).toMatchObject({ billing: 'INVOICE', ready: true });
    expect(await listed('amiable')).toMatchObject({ billing: null, ready: true });
  });

  it('writes an invoice with the version published that day, whatever is published since', async () => {
    const id = await add('Facture de formation', 'INVOICE');
    // Never published: neither a draft nor an invoice.
    for (const draft of [true, false]) expect(await write('INVOICE', id, { draft }), String(draft)).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    await publish(id, { introduction: 'Formation du mois.', mention: 'Merci de votre confiance.' });
    const draft = await write('INVOICE', id, { draft: true });
    expect(draft.status, JSON.stringify(draft.body)).toBe(200);
    const draftId = (draft.body as { id: string }).id;
    expect(billingData.parse((await call('director', 'GET', '/billing')).body).drafts?.find((item) => item.id === draftId)).toMatchObject({ templateId: id });
    const issued = await write('INVOICE', id, { draftId });
    expect(issued.status, JSON.stringify(issued.body)).toBe(200);
    const invoice = (issued.body as { id: string }).id;
    const page = await printed(invoice);
    expect(page).toContain('Formation du mois.');
    expect(page).toContain('Merci de votre confiance.');
    await publish(id, { introduction: 'Un autre texte.' });
    expect(await printed(invoice)).toBe(page);

    // A credit note takes the template of the invoice without repeating its words, or one of the firm.
    const { invoices } = creditNotesData.parse((await call('director', 'GET', '/credit-notes')).body);
    const source = invoices.find((item) => item.id === invoice)!;
    const credit = (templateId: string | null, expectedLeft: number) =>
      call('director', 'POST', '/credit-notes', {
        invoiceId: invoice,
        scope: 'PARTIAL',
        lines: [{ lineId: source.lines[0]!.id, net: 10_000 }],
        reason: 'Séance annulée',
        followUp: 'DEDUCTED',
        expectedLeft,
        draftId: null,
        templateId,
      });
    const plain = await credit(null, source.left);
    expect(plain.status, JSON.stringify(plain.body)).toBe(200);
    const first = await printed((plain.body as { id: string }).id);
    expect(first).not.toContain('Formation du mois.');
    expect(first).not.toContain('Merci de votre confiance.');
    const own = await add('Avoir de formation', 'CREDIT_NOTE');
    expect(await credit(own, source.left - 12_000)).toMatchObject({ status: 409, body: { code: 'CHANGED' } });
    await publish(own, { introduction_avoir: 'Suite à l’annulation, voici votre avoir.' });
    // An invoice template writes no credit note.
    expect((await credit(id, source.left - 12_000)).status).toBe(409);
    const kept = await call('director', 'POST', '/credit-notes/drafts', {
      invoiceId: invoice,
      scope: 'TOTAL',
      lines: [],
      reason: 'Séance annulée',
      followUp: 'DEDUCTED',
      templateId: own,
    });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    expect(creditNotesData.parse((await call('director', 'GET', '/credit-notes')).body).drafts[0]).toMatchObject({ templateId: own });
    const second = await credit(own, source.left - 12_000);
    expect(second.status, JSON.stringify(second.body)).toBe(200);
    expect(await printed((second.body as { id: string }).id)).toContain('Suite à l’annulation, voici votre avoir.');
  });

  it('writes a quote and a contract named after their template, for their own kind only', async () => {
    const quote = await add('Devis recouvrement international', 'QUOTE');
    const contract = await add('Convention grands comptes', 'CONTRACT');
    await publish(quote, { introduction: 'Une offre pour vos clients étrangers.' });
    await publish(contract);
    expect((await write('CONTRACT', quote)).status).toBe(409);
    expect((await write('INVOICE', quote)).status).toBe(409);
    expect((await write('QUOTE', 'perso-000000000000')).status).toBe(409);
    expect((await write('QUOTE', 'inconnu')).status).toBe(422);
    for (const [type, id, name] of [
      ['QUOTE', quote, 'Devis recouvrement international'],
      ['CONTRACT', contract, 'Convention grands comptes'],
    ] as const) {
      const made = await write(type, id);
      expect(made.status, JSON.stringify(made.body)).toBe(200);
      const document = (made.body as { id: string }).id;
      const seen = async () => billingData.parse((await call('director', 'GET', '/billing')).body).documents.find((item) => item.id === document);
      expect(await seen()).toMatchObject({ subject: name });
      const page = await printed(document, true);
      expect(page).toContain(name);
      if (type === 'QUOTE') expect(page).toContain('Une offre pour vos clients étrangers.');
      // Hidden, then removed: written no more, and what was issued does not change.
      expect((await call('director', 'POST', `/templates/${id}/hide`)).status).toBe(204);
      expect((await write(type, id)).status).toBe(409);
      expect((await call('director', 'POST', `/templates/${id}/show`)).status).toBe(204);
      expect((await call('director', 'DELETE', `/templates/${id}`)).status).toBe(204);
      expect((await write(type, id)).status).toBe(409);
      expect(await seen()).toMatchObject({ subject: name });
      expect(await printed(document, true)).toBe(page);
    }
    expect(await rows("SELECT DISTINCT kind FROM custom_templates WHERE kind NOT IN ('LETTER', 'EMAIL', 'SMS') ORDER BY kind")).toHaveLength(5);
  });
});
