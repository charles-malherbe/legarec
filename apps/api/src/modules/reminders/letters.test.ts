import { ADDRESS_CHECK_REQUEST, caseDetail, firmGroups, isValidSiret, publicHolidays, type DocumentHistory } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import type { CompanyRegister, Establishment } from '../../letters/companies';
import type { TrackingClient } from '../../letters/laposte';
import type { FormClient, ProofClient } from '../../letters/mysendingbox';
import { letterNamed, trackOf } from '../../letters/mysendingbox';
import { postalOf, streetLinesOf } from '../../letters/postal';
import { qrCodeSvg } from '../../letters/qrCode';
import { sweepLetters } from './letter-events.jobs';
import { Clock } from '../../platform/clock';
import { dayOf } from '../../platform/format';
import { PLACEHOLDER } from '../../platform/pdf/pdf';
import { storageFor } from '../../platform/storage/storage';
import { Vault } from '../vault/vault';

let test: TestApp;
let worker: MailWorker;
let reference = 70_000;
let siren = 553_100_000;
/** What MySendingBox was asked, and what it answers next. */
const asked: { url: string; headers: Record<string, string>; fields: Record<string, string>; file: Blob | null }[] = [];
let answer: () => Promise<{ status: number; json(): Promise<unknown> }> = () =>
  Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_test_1', mode: 'test' }) });
const letters: FormClient = (url, init) => {
  const fields: Record<string, string> = {};
  let file: Blob | null = null;
  for (const [name, value] of init.body instanceof FormData ? init.body.entries() : [])
    if (typeof value === 'string') fields[name] = value;
    else file = value;
  asked.push({ url, headers: init.headers, fields, file });
  return answer();
};
/** What La Poste was asked, and what it answers next (API Suivi v2). */
const postalAsked: { url: string; headers: Record<string, string> }[] = [];
let postalAnswer: () => Promise<{ status: number; json(): Promise<unknown> }> = () =>
  Promise.resolve({ status: 404, json: () => Promise.resolve({ returnCode: 404 }) });
const postal: TrackingClient = (url, init) => {
  postalAsked.push({ url, headers: init.headers });
  return postalAnswer();
};
/** What the storage of the proofs of MySendingBox was asked (question 316), and the file it gives next. */
const proofsAsked: { url: string; init: object }[] = [];
let proofAnswer: () => Response = () => new Response(null, { status: 404 });
const proofs: ProofClient = (url, init) => {
  proofsAsked.push({ url, init });
  return Promise.resolve(proofAnswer());
};
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const ADDRESS = 'Bâtiment B\n14 avenue des Tilleuls';

/** A case of a company with its postal address; without a first letter unless asked. */
const made = async (options: { firstLetter?: boolean; address?: string | null; debtor?: string; creditor?: string } = {}) => {
  const { firstLetter = false, address = ADDRESS } = options;
  reference += 1;
  const [creditor] = options.creditor
    ? [{ id: options.creditor }]
    : await rows<{ id: string }>("INSERT INTO creditors (name, address, postal_code, city) VALUES ($1, '3 rue du Port', '13002', 'Marseille') RETURNING id", [
        `Créancier ${reference}`,
      ]);
  const debtor =
    options.debtor ??
    (
      await rows<{ id: string }>("INSERT INTO debtors (kind, name, siren) VALUES ('COMPANY', $1, $2) RETURNING id", [
        `Débiteur ${reference}`,
        String((siren += 1)),
      ])
    )[0]!.id;
  const [found] = await rows<{ id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, first_letter_reference, first_letter_on, debtor_address, debtor_postal_code, debtor_city)
     VALUES ($1, $2, $3, $4, 'REMINDER', $5, $6, $7, '69003', 'Lyon') RETURNING id`,
    [
      `LGR-2026-${reference}`,
      creditor!.id,
      debtor,
      test.s.officerA,
      firstLetter ? `LR-2026-${String(reference).slice(-4)}` : null,
      firstLetter ? '2026-09-15' : null,
      address,
    ],
  );
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'F-2026-0712', '2026-08-15', '2026-09-14', 1860000, 1860000)",
    [found!.id, creditor!.id],
  );
  return { id: found!.id, debtor };
};
const letter = (caseId: string, template = 'FRIENDLY') =>
  call('officerA', 'POST', `/cases/${caseId}/reminders`, { channel: 'REGISTERED_LETTER', template, recipient: 'Adresse postale du dossier' });
const lines = (caseId: string) =>
  rows<{ channel: string; template: string; status: string; simulated: boolean; provider_ref: string | null; failure: string | null; document: boolean }>(
    'SELECT channel, template, status, simulated, provider_ref, failure, document_id IS NOT NULL AS document FROM sendings WHERE case_id = $1 ORDER BY created_at',
    [caseId],
  );
const firstLetter = async (caseId: string) =>
  (
    await rows<{ reference: string | null; on: string | null }>(
      "SELECT first_letter_reference AS reference, to_char(first_letter_on, 'YYYY-MM-DD') AS on FROM cases WHERE id = $1",
      [caseId],
    )
  )[0]!;
const setFirm = (field: string, value: string) =>
  rows('INSERT INTO settings (key, value, updated_by) VALUES ($1, to_jsonb($2::text), $3) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value', [
    `firm.cabinet.${field}`,
    value,
    test.s.director,
  ]);
const storeKey = async (name: string, value: string) => {
  await rows('DELETE FROM vault_secrets WHERE name = $1', [name]);
  const id = randomUUID();
  await rows('INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, $2, $3)', [id, name, new Vault(test.config).seal(id, value)]);
};
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
/**
 * Half past ten in Paris on a working day of this week: an e-mail leaves only within the hours of contact, whatever the
 * hour the tests run at.
 */
const workingHour = () => {
  const noon = Date.parse(`${dayOf(new Date())}T12:00:00Z`);
  const monday = noon - ((new Date(noon).getUTCDay() + 6) % 7) * 86_400_000;
  const day = [0, 1, 2, 3, 4, 5]
    .map((index) => new Date(monday + index * 86_400_000).toISOString().slice(0, 10))
    .find((iso) => !publicHolidays(Number(iso.slice(0, 4))).has(iso))!;
  const guess = new Date(`${day}T10:30:00Z`);
  const shown = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(guess);
  return new Date(guess.getTime() - (Number(shown.slice(0, 2)) * 60 + Number(shown.slice(3, 5)) - 630) * 60_000);
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, { letters });
  const fields = firmGroups()
    .flatMap((group) => group.items)
    .find((item) => item.id === 'cabinet')!
    .blocks.flatMap((block) => block.fields);
  const samples: Record<string, string> = { siren: '732829007', iban: 'FR7630001007941234567890185', bic: 'BDFEFRPP', address: 'Valeur du cabinet' };
  for (const field of fields.filter((item) => PLACEHOLDER.test(item.value ?? ''))) await setFirm(field.id, samples[field.id] ?? 'Valeur du cabinet');
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('an address as the post reads it', () => {
  it('is cut into lines of 45 characters at most, or refused', () => {
    expect(streetLinesOf('Bâtiment B, 14 avenue des Tilleuls')).toEqual(['Bâtiment B', '14 avenue des Tilleuls']);
    expect(streetLinesOf('  ')).toBeNull();
    expect(streetLinesOf('a, b, c, d')).toBeNull();
    expect(streetLinesOf('x'.repeat(46))).toBeNull();
    expect(postalOf('12 rue de la Paix, 75002 Paris')).toEqual({ lines: ['12 rue de la Paix'], postalCode: '75002', city: 'Paris' });
    expect(postalOf('12 rue de la Paix\n75002 Paris')).toEqual({ lines: ['12 rue de la Paix'], postalCode: '75002', city: 'Paris' });
    expect(postalOf('[ADRESSE DU CABINET]')).toBeNull();
    expect(postalOf('75002 Paris')).toBeNull();
  });
});

describe('a registered letter from a case (question 210)', () => {
  it('is refused with its reason: address of the case, first letter, address of the firm', async () => {
    const without = await made({ address: null });
    expect((await letter(without.id)).body).toEqual({ code: 'NO_ADDRESS' });
    const long = await made({ address: 'x'.repeat(60) });
    expect((await letter(long.id)).body).toEqual({ code: 'NO_ADDRESS' });
    // The firm letter and the formal notice quote the first one.
    const first = await made();
    expect((await letter(first.id, 'FIRM')).body).toEqual({ code: 'NO_FIRST_LETTER' });
    expect((await letter(first.id, 'FORMAL_NOTICE')).body).toEqual({ code: 'NO_FIRST_LETTER' });
    // The address of the firm has no postal code yet: the letter could not leave from it.
    expect((await letter(first.id)).body).toEqual({ code: 'FIRM_INCOMPLETE' });
    expect(await lines(first.id)).toEqual([]);
    await setFirm('address', '12 rue de la Paix, 75002 Paris');
  });

  it('is refused to whoever does not act on the case', async () => {
    const other = await made();
    expect(
      (await call('officerB', 'POST', `/cases/${other.id}/reminders`, { channel: 'REGISTERED_LETTER', template: 'FRIENDLY', recipient: '-' })).status,
    ).toBe(404);
    expect(await lines(other.id)).toEqual([]);
  });

  it('is written with the request, then leaves simulated without a key: kept in the case, it opens nothing', async () => {
    const found = await made();
    expect((await letter(found.id)).status).toBe(204);
    // One at a time per case.
    expect((await letter(found.id)).body).toEqual({ code: 'REMINDER_PENDING' });
    expect(await lines(found.id)).toEqual([
      { channel: 'REGISTERED_LETTER', template: 'FRIENDLY', status: 'QUEUED', simulated: false, provider_ref: null, failure: null, document: false },
    ]);
    await worker.run();
    expect(await lines(found.id)).toEqual([
      { channel: 'REGISTERED_LETTER', template: 'FRIENDLY', status: 'SENT', simulated: true, provider_ref: null, failure: null, document: true },
    ]);
    expect(asked).toEqual([]);
    // Simulated: no first letter, the e-mails stay closed.
    expect(await firstLetter(found.id)).toEqual({ reference: null, on: null });
    expect(await rows('SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = $2', [found.id, 'REMINDER_SENT'])).toEqual([
      { title: 'Relance envoyée', detail: 'Courrier recommandé · relance amiable' },
    ]);
    expect(
      await rows(
        'SELECT d.category::text, d.title, d.source::text, d.visible_to_debtor, d.contains_access_code FROM documents d JOIN sendings s ON s.document_id = d.id WHERE s.case_id = $1',
        [found.id],
      ),
    ).toEqual([
      { category: 'REMINDER_LETTER', title: 'Relance amiable (recommandé)', source: 'GENERATED', visible_to_debtor: false, contains_access_code: false },
    ]);
    // The validated text, with the mentions of the article R. 124-4 and the address the post reads.
    const page = worker.letterPages.splice(0).at(-1)!;
    expect(page).toContain('Lettre recommandée avec accusé de réception');
    const text = page.replace(/<[^>]+>/gu, ' ').replace(/\s+/gu, ' ');
    expect(text).toContain('Objet : Facture(s) impayée(s) – dossier LGR-2026-');
    expect(page).toContain('les factures F-2026-0712 émises par');
    // Laid out as the cabinet's models (06/12/2026): the logo of the kit, the references of the case, the signature of the
    // service, the claim invoice by invoice, and never a payment by card.
    expect(page).toContain('<img class="logo letter-logo" src="data:image/png;base64,');
    expect(text).toMatch(/Votre créancier : .+ N\/Réf\. : LGR-2026-\d+/u);
    expect(text).toContain('Pour le cabinet');
    expect(text).toContain('Service recouvrement');
    expect(text).toMatch(
      /Détail de la créance N° de facture Date d’émission Date d’échéance Reste dû F-2026-0712 \d{2}\/\d{2}\/\d{4} \d{2}\/\d{2}\/\d{4} [\d\s]+\.\d{2}\s€/u,
    );
    expect(text).not.toMatch(/carte bancaire|par carte/iu);
    expect(page).toMatch(/18\s600\.00\s€/u);
    // A React page since the end of Handlebars (15/12/2026): its line breaks closed, its quotes escaped.
    expect(page).toContain('14 avenue des Tilleuls<br/>');
    expect(page).toContain('69003 Lyon');
    expect(text).toContain('article L. 111-8 du code des procédures civiles d’exécution, alinéas 2 et 3');
    expect(page).toContain('Créancier');
    expect(page).not.toContain('{{');
  });

  it('carries the QR code of the space of the debtor, their identifier filled in, in place of the transfer one (30/12/2026)', async () => {
    await setFirm('address', '12 rue de la Paix, 75002 Paris');
    const found = await made();
    worker.letterPages.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    const page = worker.letterPages.splice(0).at(-1)!;
    expect(page).toContain('aria-label="QR code : ouvrir votre dossier en ligne"');
    expect(page).toContain('votre identifiant est déjà rempli');
    expect(page).not.toContain('QR code de virement');
    expect(await rows('SELECT channel FROM debtor_links WHERE case_id = $1', [found.id])).toEqual([{ channel: 'LETTER' }]);
    // A BIC between brackets refuses the request (FIRM_INCOMPLETE); put back between them after it, the letter leaves
    // without the BIC.
    const other = await made();
    expect((await letter(other.id)).status).toBe(204);
    await setFirm('bic', '[BIC]');
    try {
      await worker.run();
      const without = worker.letterPages.splice(0).at(-1)!;
      expect(await lines(other.id)).toMatchObject([{ status: 'SENT' }]);
      expect(without).toContain('<b>Par virement</b> sur le compte dédié');
      expect(without).not.toContain(', BIC ');
    } finally {
      await setFirm('bic', 'BDFEFRPP');
    }
  });

  it('counts in the monthly cap of letters of the debtor, without any override', async () => {
    const one = await made();
    const two = await made({ debtor: one.debtor });
    const three = await made({ debtor: one.debtor });
    expect((await letter(one.id)).status).toBe(204);
    expect((await letter(two.id)).status).toBe(204);
    expect((await letter(three.id)).body).toEqual({ code: 'CONTACT_CAP' });
    await worker.run();
    worker.letterPages.splice(0);
  });

  it('waits for the day of a promise of payment, when asked and before it leaves (question 218)', async () => {
    /** « Promesse de paiement » for five days from now, noted on the sheet of a call on the case. */
    const promise = (caseId: string) =>
      call('officerA', 'POST', `/calls/${caseId}/qualification`, {
        outcome: 'PROMISE_TO_PAY',
        tcxCode: 'PROMESSE',
        interlocutor: 'Comptabilité',
        notes: '',
        promise: {
          amount: 500_000,
          date: new Date(Date.parse(`${today()}T12:00:00Z`) + 5 * 86_400_000).toISOString().slice(0, 10),
          method: 'TRANSFER',
          invoices: ['F-2026-0712'],
        },
        alreadyPaid: null,
        dispute: null,
        absent: null,
        months: null,
        recall: null,
        announced: false,
        sendRecap: false,
      });
    const held = await made();
    expect((await promise(held.id)).status).toBe(204);
    expect((await letter(held.id)).body).toEqual({ code: 'PROMISE_PENDING' });
    const later = await made();
    expect((await letter(later.id)).status).toBe(204);
    expect((await promise(later.id)).status).toBe(204);
    await worker.run().catch(() => undefined);
    expect(await lines(held.id)).toEqual([]);
    expect(await lines(later.id)).toMatchObject([{ status: 'FAILED', failure: 'PROMISE_PENDING', document: false }]);
    worker.letterPages.splice(0);
  });
});

describe('Rédaction (question 210)', () => {
  const compose = (as: string, body: Record<string, unknown>) =>
    call(as, 'POST', '/documents/compose', {
      template: 'FRIENDLY',
      filters: null,
      expected: 1,
      channel: 'LETTER',
      delay: 8,
      months: 4,
      options: { table: true, pay: true, indemnity: true },
      ...body,
    });
  beforeAll(() => setFirm('address', '12 rue de la Paix, 75002 Paris'));

  it('no longer offers a template hidden or removed in Paramètres › Modèles (05/12/2026)', async () => {
    const found = await made({ firstLetter: true });
    await rows("INSERT INTO hidden_templates (code, hidden_by) VALUES ('ferme', $1)", [test.s.manager]);
    try {
      expect((await compose('officerA', { caseIds: [found.id], template: 'FIRM' })).body).toEqual({ code: 'TEMPLATE_HIDDEN' });
    } finally {
      await rows("DELETE FROM hidden_templates WHERE code = 'ferme'");
    }
  });

  it('lists the cases the caller acts on, with what the letter quotes', async () => {
    const found = await made({ firstLetter: true });
    const mine = (await call('officerA', 'GET', '/documents/compose')).body as {
      recipients: { caseId: string; address: string[]; invoices: { number: string; amount: number }[]; firstLetter: unknown; isIndividual: boolean }[];
      batch: unknown;
      firm: { name: string };
    };
    expect(mine.batch).toBeNull();
    expect(mine.recipients.find((item) => item.caseId === found.id)).toMatchObject({
      address: ['Bâtiment B', '14 avenue des Tilleuls', '69003 Lyon'],
      invoices: [{ number: 'F-2026-0712', amount: 1860000 }],
      firstLetter: { reference: expect.stringMatching(/^LR-2026-/u) as unknown },
      isIndividual: false,
    });
    const theirs = (await call('officerB', 'GET', '/documents/compose')).body as { recipients: { caseId: string }[] };
    expect(theirs.recipients.map((item) => item.caseId)).not.toContain(found.id);
  });

  it('posts a plain letter with the rules of the registered one, and the delay chosen', async () => {
    const found = await made({ firstLetter: true });
    worker.letterPages.splice(0);
    expect((await compose('officerA', { caseIds: [found.id], delay: 15 })).status).toBe(200);
    // One letter at a time per case, whatever its channel.
    expect((await compose('officerA', { caseIds: [found.id], channel: 'REGISTERED_LETTER' })).body).toEqual({ code: 'REMINDER_PENDING' });
    await worker.run();
    expect(await lines(found.id)).toMatchObject([{ channel: 'LETTER', template: 'FRIENDLY', status: 'SENT', simulated: true, document: true }]);
    expect(await rows('SELECT title FROM documents WHERE case_id = $1', [found.id])).toEqual([{ title: 'Relance amiable (courrier simple)' }]);
    const limit = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(
      new Date(Date.now() + 15 * 86_400_000),
    );
    expect(worker.letterPages.at(-1)).toContain(limit);
    expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'REMINDER_SENT'", [found.id])).toEqual([
      { detail: 'Courrier · relance amiable' },
    ]);
    // Then a week before the next one (29/12/2026).
    expect((await compose('officerA', { caseIds: [found.id], channel: 'REGISTERED_LETTER' })).body).toEqual({ code: 'TOO_SOON' });
  });

  it('keeps the PDF alone in the case, sent to nobody', async () => {
    const found = await made();
    expect((await compose('officerA', { caseIds: [found.id], channel: 'DOWNLOAD' })).status).toBe(200);
    await worker.run();
    expect(await lines(found.id)).toEqual([]);
    expect(await rows('SELECT title, source FROM documents WHERE case_id = $1', [found.id])).toEqual([{ title: 'Relance amiable', source: 'GENERATED' }]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_ADDED'", [found.id])).toEqual([
      { title: 'Courrier généré', detail: 'Relance amiable · sans envoi' },
    ]);
    expect((await compose('officerA', { caseIds: [found.id], channel: 'DOWNLOAD', template: 'FIRM' })).body).toEqual({ code: 'NO_FIRST_LETTER' });
  });

  it('keeps the certificate of a settled case, and refuses it while anything is due', async () => {
    const found = await made();
    expect((await compose('officerA', { caseIds: [found.id], channel: 'DOWNLOAD', template: 'CLEARANCE' })).body).toEqual({ code: 'NOT_SETTLED' });
    const due = (await call('officerA', 'GET', `/cases/${found.id}`)).body as { principal: number; interest: number; fees: number };
    const paid = await call('officerA', 'POST', `/cases/${found.id}/payments`, {
      method: 'CHEQUE',
      amount: due.principal + due.interest + due.fees,
      chequeNumber: String(3_000_000 + (reference % 1000)),
      bank: 'Banque Rhône',
      receivedOn: today(),
      depositedOn: null,
    });
    expect(paid.status, JSON.stringify(paid.body)).toBe(204);
    // Closed at once by the payment, and still offered, settled, for its certificate.
    const offered = (await call('officerA', 'GET', '/documents/compose')).body as { recipients: { caseId: string; settled: boolean }[] };
    expect(offered.recipients.find((item) => item.caseId === found.id)).toMatchObject({ settled: true });
    // Never registered: it needs no receipt.
    expect((await compose('officerA', { caseIds: [found.id], channel: 'REGISTERED_LETTER', template: 'CLEARANCE' })).body).toEqual({ code: 'NOT_AVAILABLE' });
    worker.letterPages.splice(0);
    const kept = await compose('officerA', { caseIds: [found.id], channel: 'DOWNLOAD', template: 'CLEARANCE' });
    expect(kept.status, JSON.stringify(kept.body)).toBe(200);
    await worker.run();
    expect(await lines(found.id)).toEqual([]);
    expect(await rows("SELECT title, category::text FROM documents WHERE case_id = $1 AND source = 'GENERATED'", [found.id])).toEqual([
      { title: 'Attestation de solde', category: 'RECEIPT' },
    ]);
    expect(worker.letterPages.at(-1)).toContain('a réglé l’intégralité des sommes dues');
    // What was received, and nothing asked any more: no account, no legal reminder of a collection (19/12/2026).
    expect(worker.letterPages.at(-1)).toContain('Détail des règlements reçus');
    expect(worker.letterPages.at(-1)).toContain('<td>Chèque</td>');
    expect(worker.letterPages.at(-1)).not.toMatch(/Par virement|L111-8/u);
    expect(worker.letterPages.at(-1)).toContain('F-2026-0712');
    // By the post, as a plain letter, for the case closed by its payment (question 210).
    const posted = await compose('officerA', { caseIds: [found.id], channel: 'LETTER', template: 'CLEARANCE' });
    expect(posted.status, JSON.stringify(posted.body)).toBe(200);
    await worker.run();
    expect(await lines(found.id)).toMatchObject([{ channel: 'LETTER', template: 'CLEARANCE', status: 'SENT', document: true }]);
    // By e-mail: the validated « Votre dossier est soldé », the certificate joined, to the main address of the case.
    expect((await compose('officerA', { caseIds: [found.id], channel: 'EMAIL_PDF', template: 'CLEARANCE' })).body).toEqual({ code: 'NO_EMAIL' });
    const [creditor] = await rows<{ creditor_id: string }>('SELECT creditor_id FROM cases WHERE id = $1', [found.id]);
    await rows(
      "INSERT INTO case_contacts (case_id, creditor_id, kind, label, value, value_normalized, source, status, is_primary) VALUES ($1, $2, 'EMAIL', 'Comptabilité', 'compta-solde@resend.dev', 'compta-solde@resend.dev', 'CREDITOR', 'VERIFIED', true)",
      [found.id, creditor!.creditor_id],
    );
    // Within the hours of contact, for the API as for the worker.
    const opening = workingHour();
    vi.spyOn(test.app.get(Clock), 'now').mockReturnValue(opening);
    await worker.stop();
    worker = startMailWorker(test, { letters, now: () => opening });
    const before = worker.simulated.length;
    const mailed = await compose('officerA', { caseIds: [found.id], channel: 'EMAIL_PDF', template: 'CLEARANCE' });
    vi.restoreAllMocks();
    expect(mailed.status, JSON.stringify(mailed.body)).toBe(200);
    await worker.run();
    expect((await lines(found.id)).at(-1)).toMatchObject({ channel: 'EMAIL', template: 'CLEARANCE', status: 'SENT', document: true });
    const message = worker.simulated.at(-1)!;
    expect(worker.simulated.length).toBe(before + 1);
    expect(message).toMatchObject({ to: 'compta-solde@resend.dev', subject: `Dossier LGR-2026-${reference} soldé` });
    expect(message.replyTo).toBeUndefined();
    expect(await rows("SELECT title FROM documents WHERE case_id = $1 AND source = 'GENERATED' ORDER BY created_at", [found.id])).toEqual([
      { title: 'Attestation de solde' },
      { title: 'Attestation de solde (courrier simple)' },
      { title: 'Attestation de solde (e-mail)' },
    ]);
    await worker.stop();
    worker = startMailWorker(test, { letters });
  });

  it('sends a batch of the manager, counted again, and says which cases a rule left out', async () => {
    const [creditor] = await rows<{ id: string }>(
      "INSERT INTO creditors (name, address, postal_code, city) VALUES ($1, '3 rue du Port', '13002', 'Marseille') RETURNING id",
      [`Groupé ${reference}`],
    );
    const first = await made({ firstLetter: true, creditor: creditor!.id });
    const none = await made({ creditor: creditor!.id });
    const filters = { creditor: creditor!.id, age: '60+' };
    const read = (as: string, age = '60+') =>
      call(as, 'GET', `/documents/compose?creditor=${creditor!.id}&age=${encodeURIComponent(age)}`).then(
        (answer) => (answer.body as { batch: Record<string, unknown> | null }).batch,
      );
    expect(await read('manager')).toMatchObject({
      debtors: 2,
      invoices: 2,
      withoutFirstLetter: 1,
      creditors: expect.arrayContaining([{ id: creditor!.id, name: expect.any(String) as unknown }]) as unknown,
    });
    expect(await read('manager', '0-30')).toMatchObject({ debtors: 0 });
    expect(await read('officerA')).toBeNull();
    const batch = (body: Record<string, unknown>, as = 'manager') => compose(as, { caseIds: null, filters, ...body });
    // The firm letter leaves out whoever has no first letter: the count confirmed is that of the screen.
    expect((await batch({ template: 'FIRM', expected: 2 })).body).toEqual({ code: 'SELECTION_CHANGED' });
    expect((await batch({ template: 'FIRM', expected: 1 })).body).toEqual({ queued: 1, skipped: [] });
    // So does a friendly reminder by plain letter or by e-mail: before the first letter, it leaves by registered letter only
    // (question 83).
    expect((await batch({ template: 'FRIENDLY', expected: 2 })).body).toEqual({ code: 'SELECTION_CHANGED' });
    expect((await batch({ template: 'FRIENDLY', channel: 'EMAIL_PDF', expected: 2 })).body).toEqual({ code: 'SELECTION_CHANGED' });
    // One letter at a time per case: the other is left out with its reason, the rest leaves.
    expect((await batch({ template: 'FRIENDLY', channel: 'REGISTERED_LETTER', expected: 2 })).body).toEqual({
      queued: 1,
      skipped: [{ id: first.id, reason: 'REMINDER_PENDING' }],
    });
    await worker.run();
    expect(await lines(first.id)).toMatchObject([{ channel: 'LETTER', template: 'FIRM', status: 'SENT' }]);
    expect(await lines(none.id)).toMatchObject([{ channel: 'REGISTERED_LETTER', template: 'FRIENDLY', status: 'SENT' }]);
    expect(await rows("SELECT params FROM audit_log WHERE action = 'LETTERS_GROUPED' ORDER BY occurred_at")).toEqual([
      { params: { count: 1 } },
      { params: { count: 1 } },
    ]);
    // Neither the formal notice nor the certificate in a batch, and the batch is the manager's.
    expect((await batch({ template: 'FORMAL_NOTICE', expected: 1 })).body).toEqual({ code: 'NOT_AVAILABLE' });
    expect((await batch({ template: 'CLEARANCE', expected: 1 })).body).toEqual({ code: 'NOT_AVAILABLE' });
    expect((await batch({ expected: 2 }, 'officerA')).status).toBe(403);
    expect((await batch({ expected: 2, filters: { creditor: 'nobody', age: '60+' } })).status).toBe(422);
  });

  it('sends a batch by the Developer in his own name (question 410, 19/12/2026), on a case of a Director too (« sans limite »)', async () => {
    const [creditor] = await rows<{ id: string }>(
      "INSERT INTO creditors (name, address, postal_code, city) VALUES ($1, '3 rue du Port', '13002', 'Marseille') RETURNING id",
      [`Délégué ${reference}`],
    );
    const ofOfficer = await made({ firstLetter: true, creditor: creditor!.id });
    const ofManager = await made({ firstLetter: true, creditor: creditor!.id });
    const ofDirector = await made({ firstLetter: true, creditor: creditor!.id });
    await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [ofManager.id, test.s.manager]);
    await rows('UPDATE cases SET officer_id = $2 WHERE id = $1', [ofDirector.id, test.s.director]);
    const filters = { creditor: creditor!.id, age: '60+' };
    const read = async (as: string) =>
      ((await call(as, 'GET', `/documents/compose?creditor=${creditor!.id}&age=60%2B`)).body as { batch: Record<string, unknown> | null }).batch;
    // The cases he acts on: those of the officer, of the manager and of the Director; the manager's two only.
    expect(await read('developerAlone')).toMatchObject({ debtors: 3, withoutFirstLetter: 0 });
    expect(await read('manager')).toMatchObject({ debtors: 2 });
    const batch = (as: string, expected: number) => compose(as, { caseIds: null, filters, template: 'FIRM', expected });
    expect((await batch('developer', 2)).body).toEqual({ code: 'SELECTION_CHANGED' });
    // No delegation of his: withdrawing the manager's changes nothing for him.
    const [withdrawn] = await rows<{ granted_by: string }>(
      "UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE kind = 'ADMINISTRATIVE' AND withdrawn_at IS NULL RETURNING granted_by",
    );
    try {
      expect(await read('developerAlone')).toMatchObject({ debtors: 3, withoutFirstLetter: 0 });
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'COLLECTION_MANAGER', $1)", [withdrawn!.granted_by]);
    }
    for (const id of [ofOfficer.id, ofManager.id, ofDirector.id]) expect(await lines(id)).toEqual([]);
    expect((await batch('developer', 3)).body).toEqual({ queued: 3, skipped: [] });
    await worker.run();
    for (const { id } of [ofOfficer, ofManager, ofDirector]) {
      expect(await lines(id)).toMatchObject([{ channel: 'LETTER', template: 'FIRM', status: 'SENT' }]);
      expect(await rows('SELECT created_by, on_behalf_of_id FROM sendings WHERE case_id = $1', [id])).toEqual([
        { created_by: test.s.developer, on_behalf_of_id: null },
      ]);
    }
    expect(await rows("SELECT params, on_behalf_of_id FROM audit_log WHERE action = 'LETTERS_GROUPED' AND actor_id = $1", [test.s.developer])).toEqual([
      { params: { count: 3 }, on_behalf_of_id: null },
    ]);
  });

  it('writes the proposal of the plan that waits for its debtor, by the post or kept in the case', async () => {
    const found = await made();
    expect((await compose('officerA', { caseIds: [found.id], channel: 'DOWNLOAD', template: 'PAYMENT_PLAN' })).body).toEqual({ code: 'NO_PLAN_PROPOSED' });
    const [{ creditor_id: creditor }] = (await rows<{ creditor_id: string }>('SELECT creditor_id FROM cases WHERE id = $1', [found.id])) as [
      { creditor_id: string },
    ];
    const first = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    // Straight in the table, without the task that writes its PDF (whose author would be the test).
    const plan = randomUUID();
    await test.database.admin.query(`BEGIN; SET LOCAL session_replication_role = replica;
      INSERT INTO payment_plans (id, case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
        VALUES ('${plan}', '${found.id}', '${creditor}', 1860000, 3, 'TRANSFER', '${first}', 'WAITING_DEBTOR', 6, false, '${test.s.officerA}');
      INSERT INTO installments (case_id, creditor_id, plan_id, number, due_on, amount_cents)
        SELECT '${found.id}', '${creditor}', '${plan}', n, '${first}'::date + (n - 1) * interval '1 month', 620000 FROM generate_series(1, 3) n;
      COMMIT;`);
    // No e-mail says « proposition d'échéancier » yet.
    expect((await compose('officerA', { caseIds: [found.id], channel: 'EMAIL_PDF', template: 'PAYMENT_PLAN' })).body).toEqual({ code: 'NOT_AVAILABLE' });
    worker.letterPages.splice(0);
    expect((await compose('officerA', { caseIds: [found.id], channel: 'LETTER', template: 'PAYMENT_PLAN' })).status).toBe(200);
    await worker.run();
    expect(await lines(found.id)).toMatchObject([{ channel: 'LETTER', template: 'PAYMENT_PLAN', status: 'SENT' }]);
    const page = worker.letterPages.at(-1)!.replace(/\s/gu, ' ');
    expect(page).toContain('un paiement en 3 échéances');
    // Each installment with what is left after it, then how to sign in the debtor's space (19/12/2026).
    for (const left of ['12 400.00', '6 200.00', '0.00 €']) expect(page, left).toContain(left);
    expect(page).toContain('3 / 3');
    expect(page).toContain('aria-label="QR code : signer l’échéancier en ligne"');
    expect(page).toContain('18 600.00');
    // Its link fills in the identifier, for 30 days after the date it gives, without the code (30/12/2026).
    expect(page).toContain('votre identifiant est déjà rempli');
    const links = await rows<{ channel: string; days: number }>(
      "SELECT channel, (expires_at AT TIME ZONE 'UTC')::date - (now() AT TIME ZONE 'Europe/Paris')::date AS days FROM debtor_links WHERE case_id = $1",
      [found.id],
    );
    expect(links).toEqual([{ channel: 'LETTER', days: 38 }]);
    expect(worker.letterPages.at(-1)).not.toContain(await qrCodeSvg(`${test.config.DEBTOR_PORTAL_URL.replace(/\/+$/u, '')}/espace/echeancier`));
    // One QR code a letter, never two: that of the signature alone (30/12/2026).
    expect(page.match(/aria-label="QR code/gu)).toHaveLength(1);
    expect(await rows("SELECT detail FROM case_events WHERE case_id = $1 AND kind = 'REMINDER_SENT'", [found.id])).toEqual([
      { detail: 'Courrier · proposition d’échéancier' },
    ]);
    expect(
      await rows("SELECT title, category::text FROM documents WHERE case_id = $1 AND source = 'GENERATED' AND category = 'PAYMENT_PLAN'", [found.id]),
    ).toEqual([{ title: 'Proposition d’échéancier (courrier simple)', category: 'PAYMENT_PLAN' }]);
    // Never a first letter, whatever the post says.
    expect((await firstLetter(found.id)).reference).toBeNull();
  });

  it('keeps a draft in the case, sent to nobody', async () => {
    const found = await made();
    expect((await call('officerA', 'POST', '/documents/compose/draft', { template: 'FRIENDLY', caseId: found.id })).status).toBe(204);
    await worker.run();
    expect(await lines(found.id)).toEqual([]);
    expect(await rows('SELECT title, original_name FROM documents WHERE case_id = $1', [found.id])).toEqual([
      { title: 'Relance amiable (brouillon)', original_name: expect.stringMatching(/^brouillon-\d{4}-\d{2}-\d{2}\.pdf$/u) as unknown },
    ]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_ADDED'", [found.id])).toEqual([
      { title: 'Brouillon de courrier enregistré', detail: 'Relance amiable · non envoyé' },
    ]);
    expect((await call('officerA', 'POST', '/documents/compose/draft', { template: 'FIRM', caseId: found.id })).body).toEqual({ code: 'NO_FIRST_LETTER' });
  });

  const preview = (as: string, caseId: string, body: Record<string, unknown> = {}) =>
    call(as, 'POST', '/documents/compose/preview', { template: 'FRIENDLY', caseId, channel: 'LETTER', delay: 15, highlight: false, ...body });

  /** A letter without what its own link changes (30/12/2026): its QR code and how to scan it; the preview has the address for everyone. */
  const shared = (html: string) => html.replace(/<svg viewBox[\s\S]*?<\/svg>/u, '').replace(/<p><b>En ligne<\/b>[\s\S]*?<\/p>/u, '');
  it('shows the very letter that leaves, and keeps nothing (26/12/2026)', async () => {
    const found = await made({ firstLetter: true });
    const seen = await preview('officerA', found.id);
    expect(seen.status).toBe(200);
    const { html, refusal, amount } = seen.body as { html: string; refusal: string | null; amount: number };
    expect([refusal, amount]).toEqual([null, 1_860_000]);
    expect(await lines(found.id)).toEqual([]);
    expect(await rows('SELECT id FROM documents WHERE case_id = $1', [found.id])).toEqual([]);
    worker.letterPages.splice(0);
    expect((await compose('officerA', { caseIds: [found.id], delay: 15 })).status).toBe(200);
    await worker.run();
    // The same page as the PDF, to the character but for its link: no signature was filed by the firm in these tests.
    expect(shared(html)).toBe(shared(worker.letterPages.splice(0).at(-1)!));
    // The values of the case marked, when asked.
    expect(((await preview('officerA', found.id, { highlight: true })).body as { html: string }).html).toContain(
      '<mark class="champ" title="{{debiteur.raison_sociale}}">',
    );
  });

  it('carries the signature of the firm as the letter that leaves (30/12/2026)', async () => {
    const found = await made({ firstLetter: true });
    const image = Buffer.alloc(33);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]).copy(image);
    image.write('IHDR', 12, 'latin1');
    image.writeUInt32BE(200, 16);
    image.writeUInt32BE(60, 20);
    image.set([8, 6], 24);
    const headers = () => ({ 'idempotency-key': randomUUID() });
    const file = new Uint8Array(image);
    expect(
      (await test.call('POST', '/staff/firm-signature/image', { as: 'director', file, headers: { 'content-type': 'image/png', ...headers() } })).status,
    ).toBe(204);
    await worker.run();
    const { html } = (await preview('officerA', found.id)).body as { html: string };
    expect(html).toContain(`src="data:image/png;base64,${image.toString('base64')}"`);
    worker.letterPages.splice(0);
    expect((await compose('officerA', { caseIds: [found.id], delay: 15 })).status).toBe(200);
    await worker.run();
    expect(shared(html)).toBe(shared(worker.letterPages.splice(0).at(-1)!));
    expect((await test.call('DELETE', '/staff/firm-signature/image', { as: 'director', headers: headers() })).status).toBe(204);
    expect(((await preview('officerA', found.id)).body as { html: string }).html).not.toContain('class="signed"');
  });

  it('names the creditor as it is shown, and by its legal name in the formal notice (30/12/2026)', async () => {
    const found = await made({ firstLetter: true });
    await rows("UPDATE creditors SET name = 'Atelier Nord', legal_name = 'ATN GROUPE 59' WHERE id = (SELECT creditor_id FROM cases WHERE id = $1)", [found.id]);
    const page = async (template: string) => ((await preview('officerA', found.id, { template })).body as { html: string }).html;
    for (const template of ['FRIENDLY', 'FIRM']) {
      const html = await page(template);
      expect(html).toContain('Atelier Nord');
      expect(html).not.toContain('ATN GROUPE 59');
    }
    expect(await page('FORMAL_NOTICE')).toContain('ATN GROUPE 59');
  });

  it('tells why a letter cannot be written, and shows none to whoever does not act on the case (26/12/2026)', async () => {
    const found = await made();
    expect((await preview('officerA', found.id, { template: 'FIRM' })).body).toEqual({ html: null, refusal: 'NO_FIRST_LETTER', amount: null });
    expect((await preview('officerA', found.id, { template: 'CLEARANCE' })).body).toEqual({ html: null, refusal: 'NOT_SETTLED', amount: null });
    expect((await preview('officerA', found.id, { delay: 10 })).status).toBe(422);
    expect((await preview('officerB', found.id)).status).toBe(404);
    expect((await preview('director', found.id)).status).toBe(403);
    expect((await preview('officerA', 'demo')).status).toBe(404);
  });

  it('finds a debtor among all the cases one acts on, or the one of a case (26/12/2026)', async () => {
    const found = await made();
    const [{ reference }] = (await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [found.id])) as [{ reference: string }];
    const ask = async (as: string, body: Record<string, unknown>) =>
      ((await call(as, 'POST', '/documents/compose/recipients', body)).body as { items: { caseId: string }[] }).items.map((item) => item.caseId);
    expect(await ask('officerA', { query: reference })).toEqual([found.id]);
    expect(await ask('officerA', { caseId: found.id })).toEqual([found.id]);
    expect(await ask('officerB', { query: reference })).toEqual([]);
    expect(await ask('officerB', { caseId: found.id })).toEqual([]);
    expect(await ask('officerA', { caseId: 'demo' })).toEqual([]);
    expect((await call('officerA', 'POST', '/documents/compose/recipients', { query: 'a' })).status).toBe(422);
  });

  it('refuses what is not open yet, another selection, and whoever does not act on the case', async () => {
    const found = await made();
    expect((await compose('officerA', { caseIds: [found.id], channel: 'EMAIL_SIGNATURE' })).body).toEqual({ code: 'NOT_AVAILABLE' });
    expect((await compose('officerA', { caseIds: [found.id], template: 'PAYMENT_PLAN' })).body).toEqual({ code: 'NO_PLAN_PROPOSED' });
    expect((await compose('officerA', { caseIds: [found.id], expected: 2 })).body).toEqual({ code: 'SELECTION_CHANGED' });
    expect((await compose('officerA', { caseIds: [found.id], delay: 10 })).status).toBe(422);
    expect((await compose('officerB', { caseIds: [found.id] })).status).toBe(404);
    expect((await compose('director', { caseIds: [found.id] })).status).toBe(403);
    expect((await call('officerA', 'POST', '/documents/compose/draft', { template: 'PAYMENT_PLAN', caseId: found.id })).body).toEqual({
      code: 'NO_PLAN_PROPOSED',
    });
    expect((await call('officerB', 'POST', '/documents/compose/draft', { template: 'FRIENDLY', caseId: found.id })).status).toBe(404);
    expect(await lines(found.id)).toEqual([]);
  });
});

describe('with the test key of MySendingBox', () => {
  beforeAll(() => storeKey('MYSENDINGBOX_TEST_API_KEY', 'test_0123456789'));

  it('is rendered by MySendingBox, posts nothing, and opens nothing', async () => {
    const found = await made();
    asked.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    expect(await lines(found.id)).toEqual([
      { channel: 'REGISTERED_LETTER', template: 'FRIENDLY', status: 'SENT', simulated: true, provider_ref: 'ltr_test_1', failure: null, document: true },
    ]);
    const [request] = asked.splice(0);
    expect(request!.url).toBe('https://api.mysendingbox.fr/letters');
    expect(request!.headers.authorization).toBe(`Basic ${Buffer.from('test_0123456789:').toString('base64')}`);
    expect(request!.headers['idempotency-key']).toMatch(/^sending\/[0-9a-f-]{36}$/u);
    expect(request!.fields).toMatchObject({
      'to.address_line1': 'Bâtiment B',
      'to.address_line2': '14 avenue des Tilleuls',
      'to.address_postalcode': '69003',
      'to.address_city': 'Lyon',
      'to.address_country': 'France',
      'from.address_line1': '12 rue de la Paix',
      'from.address_postalcode': '75002',
      'from.address_city': 'Paris',
      postage_type: 'lrar',
      address_placement: 'insert_blank_page',
      source_file_type: 'file',
    });
    expect(request!.fields['metadata[sending_id]']).toMatch(/^[0-9a-f-]{36}$/u);
    expect(new TextDecoder().decode(new Uint8Array(await request!.file!.arrayBuffer()).slice(0, 5))).toBe('%PDF-');
    expect(await firstLetter(found.id)).toEqual({ reference: null, on: null });
  });

  it('never leaves with a key that posts, outside MYSENDINGBOX_ENV=production', async () => {
    await storeKey('MYSENDINGBOX_TEST_API_KEY', 'live_0123456789');
    const found = await made();
    asked.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    expect(await lines(found.id)).toMatchObject([{ status: 'FAILED', failure: 'TEST_KEY_REQUIRED', document: false }]);
    expect(asked).toEqual([]);
    await storeKey('MYSENDINGBOX_TEST_API_KEY', 'test_0123456789');
  });
});

describe('posted for real (MYSENDINGBOX_ENV=production)', () => {
  beforeAll(async () => {
    await worker.stop();
    worker = startMailWorker(test, { letters, postal, proofs, realLetters: true });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    await setFirm('letters', 'Production');
  });

  it('still goes through the test account while the firm keeps « Test » (both are required, 05/12/2026)', async () => {
    await setFirm('letters', 'Test');
    const found = await made();
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_test_9', mode: 'test' }) });
    asked.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    expect(asked[0]!.headers.authorization).toBe(`Basic ${Buffer.from('test_0123456789:').toString('base64')}`);
    expect(await lines(found.id)).toMatchObject([{ status: 'SENT', simulated: true }]);
    expect(await firstLetter(found.id)).toEqual({ reference: null, on: null });
    await setFirm('letters', 'Production');
  });

  it('becomes the first letter of its case, once', async () => {
    const found = await made();
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_live_1', mode: 'live' }) });
    asked.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    expect(asked[0]!.headers.authorization).toBe(`Basic ${Buffer.from('live_abcdefghij:').toString('base64')}`);
    expect(await lines(found.id)).toMatchObject([{ status: 'SENT', simulated: false, provider_ref: 'ltr_live_1' }]);
    const first = await firstLetter(found.id);
    expect(first.reference).toMatch(new RegExp(`^LR-${today().slice(0, 4)}-\\d{4,}$`, 'u'));
    expect(first.on).toBe(today());
    // The next one quotes it, and changes nothing of it.
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_live_2', mode: 'live' }) });
    expect((await letter(found.id, 'FIRM')).status).toBe(204);
    await worker.run();
    expect(await firstLetter(found.id)).toEqual(first);
    const page = worker.letterPages.splice(0).at(-1)!;
    expect(page).toContain(`Ce courrier fait suite à notre premier courrier ${first.reference}`);
    expect(await rows('SELECT detail FROM case_events WHERE case_id = $1 AND kind = $2 ORDER BY occurred_at', [found.id, 'REMINDER_SENT'])).toEqual([
      { detail: 'Courrier recommandé · relance amiable' },
      { detail: 'Courrier recommandé · relance ferme' },
    ]);
  });

  it('fails when MySendingBox refuses it, and stays uncertain when nothing clear came back', async () => {
    const refused = await made();
    answer = () => Promise.resolve({ status: 422, json: () => Promise.resolve({ error: { message: 'Adresse invalide : 14 avenue des Tilleuls' } }) });
    expect((await letter(refused.id)).status).toBe(204);
    await worker.run();
    expect(await lines(refused.id)).toMatchObject([{ status: 'FAILED', failure: 'PROVIDER_REFUSED', document: true }]);
    expect(await firstLetter(refused.id)).toEqual({ reference: null, on: null });
    const unclear = await made();
    answer = () => Promise.resolve({ status: 502, json: () => Promise.resolve({}) });
    expect((await letter(unclear.id)).status).toBe(204);
    await worker.run();
    expect(await lines(unclear.id)).toMatchObject([{ status: 'UNCERTAIN', failure: null, document: true }]);
    // Neither the address nor what MySendingBox said in the journals.
    for (const line of test.logs) expect(line).not.toContain('Tilleuls');
  });
  /** What MySendingBox says of the letter `ref` when asked, with the number La Poste tracks it by once it is known. */
  const knows = (ref: string, events: { name: string; created_at: string }[], mode = 'live', tracking?: string) => {
    answer = () =>
      Promise.resolve({
        status: 200,
        json: () =>
          Promise.resolve({ _id: ref, mode, events, to: { address_line1: '14 avenue des Tilleuls' }, ...(tracking ? { tracking_number: tracking } : {}) }),
      });
  };
  const hook = (body: unknown) =>
    test.call('POST', '/hooks/mysendingbox', { file: Buffer.from(JSON.stringify(body)), headers: { 'content-type': 'application/json' } });
  const sentLetter = async (ref: string) => {
    const found = await made();
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: ref, mode: 'live' }) });
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    return found;
  };
  const facts = (caseId: string) =>
    rows<{ posted: boolean; delivered: boolean; undelivered: string | null }>(
      'SELECT confirmed_at IS NOT NULL AS posted, delivered_at IS NOT NULL AS delivered, undelivered_reason AS undelivered FROM sendings WHERE case_id = $1',
      [caseId],
    );
  const tracked = async (caseId: string) =>
    await rows<{ title: string; detail: string }>(
      "SELECT title, detail FROM case_events WHERE case_id = $1 AND kind IN ('REMINDER_PRESENTED', 'REMINDER_DELIVERED', 'REMINDER_UNDELIVERED') ORDER BY occurred_at",
      [caseId],
    );

  it('is followed by what MySendingBox says when asked, never by the body of a webhook', async () => {
    const found = await sentLetter('ltr_track_1');
    // The body says « distributed »; MySendingBox, asked, says only « sent ».
    knows('ltr_track_1', [
      { name: 'letter.created', created_at: new Date(Date.now() - 60_000).toISOString() },
      { name: 'letter.sent', created_at: new Date().toISOString() },
    ]);
    asked.splice(0);
    expect((await hook({ event: { name: 'letter.distributed', letter: 'ltr_track_1' }, letter: { _id: 'ltr_track_1' } })).status).toBe(204);
    await worker.run();
    expect(asked.map((call) => call.url)).toEqual(['https://api.mysendingbox.fr/letters/ltr_track_1']);
    expect(asked[0]!.headers.authorization).toBe(`Basic ${Buffer.from('live_abcdefghij:').toString('base64')}`);
    expect(await facts(found.id)).toEqual([{ posted: true, delivered: false, undelivered: null }]);
    expect(await tracked(found.id)).toEqual([]);
    // Then distributed, and asked by the clock: written once. Two webhooks of the same minute ask once (a minute may turn).
    knows('ltr_track_1', [
      { name: 'letter.sent', created_at: new Date(Date.now() - 30_000).toISOString() },
      { name: 'letter.distributed', created_at: new Date().toISOString() },
    ]);
    const before = (await rows<{ n: number }>("SELECT count(*)::int AS n FROM outbox WHERE name = 'letter-refresh'"))[0]!.n;
    for (let i = 0; i < 3; i += 1) expect((await hook({ event: { letter: 'ltr_track_1' } })).status).toBe(204);
    const after = (await rows<{ n: number }>("SELECT count(*)::int AS n FROM outbox WHERE name = 'letter-refresh'"))[0]!.n;
    // Once a minute at most for a letter: these three, and the first, ask once or twice.
    expect(after - before).toBeLessThanOrEqual(1);
    await worker.run();
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(await facts(found.id)).toEqual([{ posted: true, delivered: true, undelivered: null }]);
    expect(await tracked(found.id)).toEqual([{ title: 'Courrier distribué', detail: 'Courrier recommandé · relance amiable' }]);
    // Delivered, it is asked about by the clock for its signed acknowledgment alone (question 316): nothing more is written.
    asked.splice(0);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(asked.filter((call) => call.url.endsWith('ltr_track_1'))).toHaveLength(1);
    expect(await tracked(found.id)).toEqual([{ title: 'Courrier distribué', detail: 'Courrier recommandé · relance amiable' }]);
    for (const line of test.logs) expect(line).not.toContain('Tilleuls');
  });

  describe('its signed acknowledgment (question 316)', () => {
    const PROOF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
    const LINK = 'https://lifebot.s3.amazonaws.com/proofs/delivery_proof_ltr.pdf?X-Amz-Signature=0123abcd';
    const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
    /** MySendingBox says the letter `ref` was delivered, with the link of its proof when it has one. */
    const delivered = (ref: string, proof?: string, filing?: string) => {
      answer = () =>
        Promise.resolve({
          status: 200,
          json: () =>
            Promise.resolve({
              _id: ref,
              mode: 'live',
              events: [
                { name: 'letter.sent', created_at: ago(60) },
                { name: 'letter.distributed', created_at: ago(30) },
                ...(proof ? [{ name: 'letter.delivery_proof', created_at: ago(1) }] : []),
              ],
              ...(filing ? { filing_proof: { _id: 'file_proof_2', url: filing } } : {}),
              ...(proof ? { delivery_proof: { _id: 'file_proof_1', url: proof, path: 'proofs/delivery_proof_ltr.pdf' } } : {}),
            }),
        });
    };
    const acknowledgment = async (caseId: string) =>
      (
        await rows<{ id: string; category: string; kind: string; title: string; name: string; source: string; scan: string; shared: boolean }>(
          `SELECT d.id, d.category, d.kind, d.title, d.original_name AS name, d.source, d.scan_status AS scan, d.shared_with_creditor_at IS NOT NULL AS shared
           FROM sendings s JOIN documents d ON d.id = s.acknowledgment_id WHERE s.case_id = $1`,
          [caseId],
        )
      )[0];
    const exchange = async (caseId: string) =>
      caseDetail.parse((await call('officerA', 'GET', `/cases/${caseId}`)).body).exchanges.find((item) => item.channel === 'REGISTERED_LETTER')!;

    it('is downloaded once given, filed in the documents of the case, and shown once ClamAV found it clean', async () => {
      const found = await sentLetter('ltr_ack_1');
      // Delivered, without its proof yet: nothing is downloaded.
      delivered('ltr_ack_1');
      proofsAsked.splice(0);
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect(await facts(found.id)).toEqual([{ posted: true, delivered: true, undelivered: null }]);
      expect(proofsAsked).toEqual([]);
      expect(await acknowledgment(found.id)).toBeUndefined();
      // MySendingBox tells it has the proof: the letter is asked again, its proof downloaded without any key.
      delivered('ltr_ack_1', LINK);
      proofAnswer = () => new Response(PROOF, { status: 200, headers: { 'content-type': 'application/pdf' } });
      expect((await hook({ event: { name: 'letter.delivery_proof', letter: 'ltr_ack_1' } })).status).toBe(204);
      await worker.run();
      expect(proofsAsked.map((call) => call.url)).toEqual([LINK]);
      expect(Object.keys(proofsAsked[0]!.init).sort()).toEqual(['method', 'signal']);
      const filed = await acknowledgment(found.id);
      expect(filed).toMatchObject({
        category: 'EVIDENCE',
        kind: 'PDF',
        title: 'AR signé · Courrier recommandé · relance amiable',
        name: `ar-signe-${today()}.pdf`,
        source: 'PROVIDER',
        scan: 'PENDING',
        shared: false,
      });
      // Read by ClamAV before anyone may open it: until then, the line says « distributed ».
      expect(await exchange(found.id)).toMatchObject({ delivery: 'DELIVERED', acknowledgmentId: null });
      await worker.run();
      expect(await acknowledgment(found.id)).toMatchObject({ scan: 'CLEAN' });
      expect(await exchange(found.id)).toMatchObject({ delivery: 'ACKNOWLEDGED', acknowledgmentId: filed!.id });
      const file = await test.call('GET', `/staff/documents/${filed!.id}/file`, { as: 'officerA' });
      expect(file.status).toBe(200);
      expect(Buffer.from(file.body as Uint8Array).equals(PROOF)).toBe(true);
      // Said in the history of the case, never to the creditor.
      expect(
        await rows("SELECT title, detail, visible_to_creditor FROM case_events WHERE case_id = $1 AND kind = 'REMINDER_ACKNOWLEDGED'", [found.id]),
      ).toEqual([
        { title: 'Accusé de réception reçu', detail: 'Courrier recommandé · relance amiable · AR signé rangé dans les documents', visible_to_creditor: false },
      ]);
      // Filed once: neither the webhook nor the clock asks about it again, and the line keeps it.
      asked.splice(0);
      expect((await hook({ event: { name: 'letter.delivery_proof', letter: 'ltr_ack_1' } })).status).toBe(204);
      await worker.run();
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect(proofsAsked).toHaveLength(1);
      // Asked again for its proof of posting alone, not given yet (11/12/2026).
      expect(asked.filter((call) => call.url.endsWith('ltr_ack_1')).length).toBeLessThanOrEqual(2);
      await expect(test.database.admin.query('UPDATE sendings SET acknowledgment_id = NULL WHERE case_id = $1', [found.id])).rejects.toThrow(
        'what the provider said of a sending is written once',
      );
      // Neither the link nor its signature in the journals.
      for (const line of test.logs) expect(line).not.toMatch(/lifebot|X-Amz-Signature|0123abcd/u);
    });

    it('files the proof of posting too, and lists both with the letter as proofs of sending, each reading audited (11/12/2026)', async () => {
      const found = await sentLetter('ltr_proof_1');
      delivered('ltr_proof_1', LINK, 'https://lifebot.s3.amazonaws.com/proofs/filing_proof_ltr.pdf?X-Amz-Signature=0123abcd');
      proofAnswer = () => new Response(PROOF, { status: 200, headers: { 'content-type': 'application/pdf' } });
      await sweepLetters(worker.asWorker, worker.letterTracking);
      await worker.run();
      const read = async () => caseDetail.parse((await call('officerA', 'GET', `/cases/${found.id}`)).body);
      const seen = await read();
      expect(seen.proofs.map(({ kind, provider, title }) => ({ kind, provider, title }))).toEqual(
        expect.arrayContaining([
          { kind: 'ACKNOWLEDGMENT', provider: 'MYSENDINGBOX', title: 'Courrier recommandé · relance amiable' },
          { kind: 'FILING', provider: 'MYSENDINGBOX', title: 'Courrier recommandé · relance amiable' },
          { kind: 'COPY', provider: 'MYSENDINGBOX', title: 'Courrier recommandé · relance amiable' },
        ]),
      );
      // The tab « Documents » counts and lists them, those of this case alone.
      expect(seen.documentCount).toBe(3);
      const listed = await test.call('POST', `/staff/documents/search?case=${found.id}`, { as: 'officerA', body: { query: '' } });
      expect((listed.body as { items: { caseId: string }[] }).items.map((item) => item.caseId)).toEqual([found.id, found.id, found.id]);
      expect(seen.exchanges.find((item) => item.channel === 'REGISTERED_LETTER')).toMatchObject({ provider: 'MYSENDINGBOX', delivery: 'ACKNOWLEDGED' });
      const filing = seen.proofs.find((item) => item.kind === 'FILING')!;
      const file = await test.call('GET', `/staff/documents/${filing.id}/proof`, { as: 'officerA' });
      expect(file.status).toBe(200);
      expect(file.headers.get('content-disposition')).toBe('attachment; filename="preuve-envoi.pdf"');
      expect((await test.call('GET', `/staff/documents/${filing.id}/proof`, { as: 'officerB' })).status).toBe(404);
      expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'SENDING_PROOF_READ' AND entity_id = $1", [filing.id])).toEqual([
        { actor_id: test.s.officerA },
      ]);
      // Filed once, and kept.
      proofsAsked.splice(0);
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect((await read()).documentCount).toBe(3);
      await expect(test.database.admin.query('UPDATE sendings SET filing_proof_id = NULL WHERE case_id = $1', [found.id])).rejects.toThrow(
        'the proof of a sending is written once',
      );
    });

    it('is never asked elsewhere, nor kept when the file is not a PDF or an image; the next run tries again', async () => {
      const found = await sentLetter('ltr_ack_2');
      proofsAsked.splice(0);
      // Another host, plain http, a name or a port in the link: never asked.
      for (const link of [
        'https://lifebot.s3.amazonaws.com.example.net/proof.pdf',
        'http://lifebot.s3.amazonaws.com/proof.pdf',
        'https://user@lifebot.s3.amazonaws.com/proof.pdf',
        'https://lifebot.s3.amazonaws.com:8443/proof.pdf',
        'https://169.254.169.254/latest/meta-data/',
      ]) {
        delivered('ltr_ack_2', link);
        await sweepLetters(worker.asWorker, worker.letterTracking);
      }
      expect(proofsAsked).toEqual([]);
      expect(await facts(found.id)).toEqual([{ posted: true, delivered: true, undelivered: null }]);
      // A page instead of the proof: refused, and said by its code alone.
      delivered('ltr_ack_2', 'https://seeuletter.s3-eu-west-1.amazonaws.com/proofs/ar.pdf?X-Amz-Signature=0123abcd');
      proofAnswer = () => new Response('<!doctype html><title>Accès refusé</title>', { status: 200, headers: { 'content-type': 'application/pdf' } });
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect(proofsAsked).toHaveLength(1);
      expect(await acknowledgment(found.id)).toBeUndefined();
      expect(test.logs.some((line) => line.includes('acknowledgment not filed') && line.includes('PROVIDER_FILE_REFUSED'))).toBe(true);
      // A PDF that would run something: refused too. A refusal of the host: said as such.
      proofAnswer = () => new Response(`%PDF-1.4\n1 0 obj << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >> endobj\n%%EOF\n`, { status: 200 });
      await sweepLetters(worker.asWorker, worker.letterTracking);
      proofAnswer = () => new Response('expired', { status: 403 });
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect(test.logs.some((line) => line.includes('acknowledgment not filed') && line.includes('PROVIDER_FAILED'))).toBe(true);
      expect(await acknowledgment(found.id)).toBeUndefined();
      // The card scanned as an image, the next time: filed.
      const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
      proofAnswer = () => new Response(PNG, { status: 200 });
      await sweepLetters(worker.asWorker, worker.letterTracking);
      expect(await acknowledgment(found.id)).toMatchObject({ kind: 'PNG', name: `ar-signe-${today()}.png`, source: 'PROVIDER' });
      for (const line of test.logs) expect(line).not.toMatch(/seeuletter|X-Amz-Signature|0123abcd/u);
    });
  });

  it('says when a letter came back, and leaves a letter it does not know, or of the other mode', async () => {
    const found = await sentLetter('ltr_track_2');
    knows('ltr_track_2', [
      { name: 'letter.sent', created_at: new Date(Date.now() - 60_000).toISOString() },
      { name: 'letter.returned_to_sender', created_at: new Date().toISOString() },
    ]);
    // Without any webhook: the clock asks the letters on their way.
    asked.splice(0);
    expect(await sweepLetters(worker.asWorker, worker.letterTracking)).toBeGreaterThanOrEqual(1);
    expect(asked.map((call) => call.url)).toContain('https://api.mysendingbox.fr/letters/ltr_track_2');
    expect(await facts(found.id)).toEqual([{ posted: true, delivered: false, undelivered: 'RETURNED' }]);
    expect(await tracked(found.id)).toEqual([{ title: 'Courrier non distribué', detail: 'Courrier recommandé · relance amiable · retourné à l’expéditeur' }]);
    // Unknown here: MySendingBox is not even asked. Nothing readable: 204 all the same.
    asked.splice(0);
    expect((await hook({ event: { letter: 'ltr_somebody_else' } })).status).toBe(204);
    expect((await test.call('POST', '/hooks/mysendingbox')).status).toBe(204);
    await worker.run();
    expect(asked).toEqual([]);
    // A test letter under one of our names changes nothing.
    const other = await sentLetter('ltr_track_3');
    knows('ltr_track_3', [{ name: 'letter.distributed', created_at: new Date().toISOString() }], 'test');
    expect((await hook({ event: { letter: 'ltr_track_3' } })).status).toBe(204);
    await worker.run();
    expect(await facts(other.id)).toEqual([{ posted: false, delivered: false, undelivered: null }]);
  });

  /** What La Poste says of the number `number` when asked: codes and dates, with labels that name a post office. */
  const postalKnows = (number: string, events: { code: string; date: string }[]) => {
    postalAnswer = () =>
      Promise.resolve({
        status: 200,
        json: () =>
          Promise.resolve({
            returnCode: 200,
            shipment: { idShip: number, event: events.map((event) => ({ ...event, label: 'Bureau de poste de Lyon Part-Dieu' })) },
          }),
      });
  };
  const postalFacts = (caseId: string) =>
    rows<{ number: string | null; presented: boolean; delivered: boolean }>(
      'SELECT tracking_number AS number, presented_at IS NOT NULL AS presented, delivered_at IS NOT NULL AS delivered FROM sendings WHERE case_id = $1',
      [caseId],
    );
  const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();

  it('keeps the number of a registered letter, and asks La Poste about it once its key is typed (API Suivi v2)', async () => {
    await rows("DELETE FROM vault_secrets WHERE name = 'LAPOSTE_API_KEY'");
    const found = await sentLetter('ltr_postal_1');
    knows('ltr_postal_1', [{ name: 'letter.sent', created_at: minutesAgo(30) }], 'live', '1A 012 345 6789 0');
    postalAsked.splice(0);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    // Without the key of La Poste, the number is kept all the same; La Poste is not asked.
    expect(await postalFacts(found.id)).toEqual([{ number: '1A01234567890', presented: false, delivered: false }]);
    expect(postalAsked).toEqual([]);
    await storeKey('LAPOSTE_API_KEY', 'okapi-key-of-the-firm');
    postalKnows('1A01234567890', [
      { code: 'PC1', date: minutesAgo(20) },
      { code: 'AG1', date: minutesAgo(10) },
    ]);
    // MySendingBox no longer gives the number: the one kept is asked about, the key in a header.
    knows('ltr_postal_1', [{ name: 'letter.sent', created_at: minutesAgo(30) }]);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(postalAsked).toEqual([
      {
        url: 'https://api.laposte.fr/suivi/v2/idships/1A01234567890?lang=fr_FR',
        headers: { 'x-okapi-key': 'okapi-key-of-the-firm', accept: 'application/json' },
      },
    ]);
    expect(await postalFacts(found.id)).toEqual([{ number: '1A01234567890', presented: true, delivered: false }]);
    expect(await tracked(found.id)).toEqual([{ title: 'Courrier avisé', detail: 'Courrier recommandé · relance amiable · en instance au bureau de poste' }]);
    // Collected at the post office: delivered, each fact said once.
    postalKnows('1A01234567890', [
      { code: 'AG1', date: minutesAgo(10) },
      { code: 'DI1', date: minutesAgo(1) },
    ]);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(await postalFacts(found.id)).toEqual([{ number: '1A01234567890', presented: true, delivered: true }]);
    expect(await tracked(found.id)).toEqual([
      { title: 'Courrier avisé', detail: 'Courrier recommandé · relance amiable · en instance au bureau de poste' },
      { title: 'Courrier distribué', detail: 'Courrier recommandé · relance amiable' },
    ]);
    // Neither the number, nor what La Poste said, nor its key in the journals.
    for (const line of test.logs) expect(line).not.toMatch(/1A01234567890|Part-Dieu|okapi-key/u);
  });

  it('writes what MySendingBox says when La Poste cannot be read, and never keeps a number that is not one', async () => {
    await storeKey('LAPOSTE_API_KEY', 'okapi-key-of-the-firm');
    const found = await sentLetter('ltr_postal_2');
    knows(
      'ltr_postal_2',
      [
        { name: 'letter.sent', created_at: minutesAgo(30) },
        { name: 'letter.distributed', created_at: minutesAgo(1) },
      ],
      'live',
      '1A99999999990',
    );
    postalAnswer = () => Promise.resolve({ status: 500, json: () => Promise.resolve({ returnMessage: 'Erreur sur 1A99999999990' }) });
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(await postalFacts(found.id)).toEqual([{ number: '1A99999999990', presented: false, delivered: true }]);
    expect(test.logs.some((line) => line.includes('letter not read at La Poste') && line.includes('PROVIDER_FAILED'))).toBe(true);
    for (const line of test.logs) expect(line).not.toContain('1A99999999990');
    // A number of another shape is not kept, and La Poste is not asked about it.
    const other = await sentLetter('ltr_postal_3');
    knows('ltr_postal_3', [{ name: 'letter.sent', created_at: minutesAgo(30) }], 'live', '1A0123-?');
    postalAsked.splice(0);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(await postalFacts(other.id)).toEqual([{ number: null, presented: false, delivered: false }]);
    expect(postalAsked).toEqual([]);
  });

  it('never makes a plain letter the first letter: before it, a friendly reminder leaves by registered letter only (question 83)', async () => {
    const found = await made();
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_plain_1', mode: 'live' }) });
    asked.splice(0);
    const friendly = (channel: string) =>
      call('officerA', 'POST', '/documents/compose', {
        template: 'FRIENDLY',
        caseIds: [found.id],
        filters: null,
        expected: 1,
        channel,
        delay: 8,
        months: 4,
        options: { table: true, pay: true, indemnity: true },
      });
    expect((await friendly('LETTER')).body).toEqual({ code: 'NO_FIRST_LETTER' });
    expect((await friendly('EMAIL_PDF')).body).toEqual({ code: 'NO_FIRST_LETTER' });
    // The PDF alone is sent to nobody: it waits for nothing.
    expect((await friendly('DOWNLOAD')).status).toBe(200);
    await worker.run();
    expect(asked).toEqual([]);
    expect(await lines(found.id)).toEqual([]);
    expect(await firstLetter(found.id)).toEqual({ reference: null, on: null });
  });

  it('dates the formal notice of its sending, then of its delivery (question 98)', async () => {
    const found = await made({ firstLetter: true });
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_notice_1', mode: 'live' }) });
    await setFirm('address', '12 rue de la Paix, 75002 Paris');
    expect((await letter(found.id, 'FORMAL_NOTICE')).status).toBe(204);
    await worker.run();
    const day = async () =>
      (await rows<{ on: string | null }>("SELECT to_char(formal_notice_on, 'YYYY-MM-DD') AS on FROM cases WHERE id = $1", [found.id]))[0]!.on;
    expect(await day()).toBe(today());
    // Posted three days ago, distributed now: the interest runs from the delivery.
    // Past the guard of the lines, which never lets a date go back: for this test only. Days of Paris: three times 24 hours
    // would fall on another day around a change of hour.
    await test.database.admin.query(
      `BEGIN; SET LOCAL session_replication_role = replica;
       SET LOCAL TIME ZONE 'Europe/Paris';
       UPDATE sendings SET created_at = created_at - interval '3 days', sent_at = sent_at - interval '3 days' WHERE case_id = '${found.id}';
       UPDATE cases SET formal_notice_on = formal_notice_on - 3 WHERE id = '${found.id}'; COMMIT;`,
    );
    const earlier = await day();
    knows('ltr_notice_1', [{ name: 'letter.distributed', created_at: new Date().toISOString() }]);
    await sweepLetters(worker.asWorker, worker.letterTracking);
    expect(earlier).not.toBe(today());
    expect(await day()).toBe(today());
    expect(await tracked(found.id)).toEqual([{ title: 'Courrier distribué', detail: 'Courrier recommandé · mise en demeure' }]);
  });

  describe('an address to check once a letter came back (lot 7)', () => {
    const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n');
    /** The letter the check of the case names, if any. */
    const held = async (caseId: string) =>
      (await rows<{ sending: string | null }>('SELECT address_check_sending::text AS sending FROM cases WHERE id = $1', [caseId]))[0]!.sending;
    const sendingsOf = async (caseId: string) =>
      (await rows<{ id: string }>('SELECT id FROM sendings WHERE case_id = $1 ORDER BY created_at', [caseId])).map((row) => row.id);
    const checks = (caseId: string) =>
      rows<{ title: string; detail: string; tone: string; visible: boolean }>(
        "SELECT title, detail, tone::text AS tone, visible_to_creditor AS visible FROM case_events WHERE case_id = $1 AND kind IN ('ADDRESS_TO_CHECK', 'ADDRESS_CONFIRMED') ORDER BY occurred_at",
        [caseId],
      );
    const addressCheck = async (caseId: string) =>
      ((await call('officerA', 'GET', `/cases/${caseId}`)).body as { addressCheck: { since: string; reason: string; sending: string } | null }).addressCheck;
    /** MySendingBox says the letter `ref` came back (`name`), after a notice of the postman when `presented`. */
    const comesBack = async (ref: string, name: string, presented = false) => {
      knows(ref, [
        { name: 'letter.sent', created_at: minutesAgo(30) },
        ...(presented ? [{ name: 'letter.waiting_to_be_withdrawn', created_at: minutesAgo(20) }] : []),
        { name, created_at: minutesAgo(1) },
      ]);
      await sweepLetters(worker.asWorker, worker.letterTracking);
    };
    const confirm = (caseId: string, sending: string, as = 'manager') => call(as, 'POST', `/cases/${caseId}/address/confirm`, { sending });
    const composed = (as: string, body: Record<string, unknown>) =>
      call(as, 'POST', '/documents/compose', {
        template: 'FIRM',
        filters: null,
        expected: 1,
        channel: 'LETTER',
        delay: 8,
        months: 4,
        options: { table: true, pay: true, indemnity: true },
        ...body,
      });
    const filed = async (caseId: string) => {
      const file = await storageFor(test.config).put(PDF);
      const [found] = await rows<{ id: string }>(
        `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, scan_status, scanned_at, contains_access_code)
         SELECT id, creditor_id, 'EVIDENCE', 'PDF', 'Pièce', 'piece.pdf', $2, $3, $4, 'UPLOAD', 'CLEAN', now(), false FROM cases WHERE id = $1 RETURNING id`,
        [caseId, file.key, file.size, file.sha256],
      );
      return found!.id;
    };
    /** « Modifier le débiteur » of the manager: another street, with a SIRET of the company of the debtor. */
    const change = async (caseId: string, address: string) => {
      const [debtor] = await rows<{ siren: string }>('SELECT d.siren FROM cases c JOIN debtors d ON d.id = c.debtor_id WHERE c.id = $1', [caseId]);
      const siret = Array.from({ length: 100 }, (_, n) => `${debtor!.siren}${String(n).padStart(5, '0')}`).find((value) => isValidSiret(value))!;
      return call('manager', 'PUT', `/cases/${caseId}/debtor-details`, {
        siret,
        address,
        postalCode: '69003',
        city: 'Lyon',
        contactName: '',
        contactTitle: '',
      });
    };

    it('holds every letter of a case whose letter came back for a wrong address, until a colleague confirms it', async () => {
      const found = await sentLetter('ltr_check_1');
      const [returned] = await sendingsOf(found.id);
      await comesBack('ltr_check_1', 'letter.wrong_address');
      expect(await held(found.id)).toBe(returned);
      expect(await checks(found.id)).toEqual([
        {
          title: 'Adresse à vérifier',
          detail: 'Courrier recommandé · relance amiable · adresse erronée : aucun courrier ne part avant que l’adresse soit confirmée ou corrigée',
          tone: 'warning',
          visible: false,
        },
      ]);
      expect(await addressCheck(found.id)).toEqual({
        since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u) as unknown,
        reason: 'WRONG_ADDRESS',
        sending: returned,
      });
      // No letter leaves: from the case, Rédaction or Documents. The PDF alone and the e-mail are not held.
      expect((await letter(found.id, 'FIRM')).body).toEqual({ code: 'ADDRESS_TO_CHECK' });
      expect((await composed('officerA', { caseIds: [found.id] })).body).toEqual({ code: 'ADDRESS_TO_CHECK' });
      expect((await composed('officerA', { caseIds: [found.id], channel: 'REGISTERED_LETTER' })).body).toEqual({ code: 'ADDRESS_TO_CHECK' });
      expect((await call('officerA', 'POST', `/documents/${await filed(found.id)}/send`)).body).toEqual({ code: 'ADDRESS_TO_CHECK' });
      expect((await composed('officerA', { caseIds: [found.id], channel: 'EMAIL_PDF' })).body).not.toEqual({ code: 'ADDRESS_TO_CHECK' });
      expect((await composed('officerA', { caseIds: [found.id], channel: 'DOWNLOAD' })).status).toBe(200);
      expect(await sendingsOf(found.id)).toEqual([returned]);
      // Confirmed by whoever acts on the case, naming the letter that came back: never another one, nor by anyone else.
      expect((await confirm(found.id, randomUUID())).body).toEqual({ code: 'CHANGED' });
      // The manager and the Director on their cases (question 341): never a claims officer, even the one of the case.
      expect((await confirm(found.id, returned!, 'officerB')).status).toBe(403);
      expect((await confirm(found.id, returned!, 'officerA')).status).toBe(403);
      expect((await confirm(found.id, returned!, 'director')).status).toBe(403);
      expect(await held(found.id)).toBe(returned);
      expect((await confirm(found.id, returned!)).status).toBe(204);
      expect(await held(found.id)).toBeNull();
      expect(await addressCheck(found.id)).toBeNull();
      expect((await checks(found.id)).at(-1)).toEqual({
        title: 'Adresse confirmée',
        detail: 'Après un courrier revenu : les courriers peuvent repartir',
        tone: 'info',
        visible: false,
      });
      expect(await rows("SELECT params FROM audit_log WHERE action = 'DEBTOR_ADDRESS_CONFIRMED' AND entity_id = $1", [found.id])).toEqual([{ params: {} }]);
      expect((await confirm(found.id, returned!)).body).toEqual({ code: 'CHANGED' });
      // The letters leave again.
      expect((await letter(found.id, 'FIRM')).status).toBe(204);
      answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_check_1b', mode: 'live' }) });
      await worker.run();
      expect(await lines(found.id)).toMatchObject([
        { template: 'FRIENDLY', status: 'SENT' },
        { template: 'FIRM', status: 'SENT', provider_ref: 'ltr_check_1b' },
      ]);
    });

    it('holds a letter returned without a notice; not one left waiting at the post office, nor an address changed since', async () => {
      const returned = await sentLetter('ltr_check_2');
      await comesBack('ltr_check_2', 'letter.returned_to_sender');
      expect(await held(returned.id)).toBe((await sendingsOf(returned.id))[0]);
      expect((await addressCheck(returned.id))?.reason).toBe('RETURNED');
      // « Modifier le débiteur » changes the address: the check is lifted with it.
      expect((await change(returned.id, '15 avenue des Tilleuls')).status).toBe(204);
      expect(await held(returned.id)).toBeNull();
      expect((await letter(returned.id, 'FIRM')).status).toBe(204);
      answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_check_2b', mode: 'live' }) });
      await worker.run();
      // A notice was left: the address was found, the letter was not collected.
      const noticed = await sentLetter('ltr_check_3');
      await comesBack('ltr_check_3', 'letter.returned_to_sender', true);
      expect(await held(noticed.id)).toBeNull();
      expect(await checks(noticed.id)).toEqual([]);
      // The address changed after the letter was asked: what came back says nothing of the new one.
      const moved = await sentLetter('ltr_check_4');
      expect((await change(moved.id, '2 place Bellecour')).status).toBe(204);
      await comesBack('ltr_check_4', 'letter.wrong_address');
      expect(await facts(moved.id)).toEqual([{ posted: true, delivered: false, undelivered: 'WRONG_ADDRESS' }]);
      expect(await held(moved.id)).toBeNull();
      expect(await checks(moved.id)).toEqual([]);
    });

    it('asks the creditor in its space (question 340), with the usual notice, and withdraws it once the address is settled', async () => {
      const requests = (caseId: string) =>
        rows<{ id: string; topic: string; state: string; author: string | null; text: string }>(
          'SELECT id, topic::text AS topic, state::text AS state, author_id AS author, text FROM creditor_requests WHERE case_id = $1 ORDER BY created_at',
          [caseId],
        );
      const found = await made({ creditor: test.s.creditorA });
      answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_check_6', mode: 'live' }) });
      expect((await letter(found.id)).status).toBe(204);
      await worker.run();
      await comesBack('ltr_check_6', 'letter.wrong_address');
      const [asked] = await requests(found.id);
      expect(asked).toMatchObject({ topic: 'ADDRESS_CHECK', state: 'OPEN', author: null, text: ADDRESS_CHECK_REQUEST });
      expect(await rows("SELECT payload FROM outbox WHERE name = 'creditor-request-auto' AND payload ->> 'case' = $1", [found.id])).toEqual([
        { payload: { request: asked!.id, case: found.id, recipient: test.s.partnerA } },
      ]);
      expect(await rows("SELECT detail, visible_to_creditor AS visible FROM case_events WHERE case_id = $1 AND kind = 'CREDITOR_REQUEST'", [found.id])).toEqual(
        [{ detail: 'Adresse à vérifier · envoyée automatiquement', visible: false }],
      );
      const before = worker.simulated.length;
      await worker.run();
      const sent = worker.simulated.slice(before);
      expect(sent.map((message) => [message.to, message.subject])).toEqual([['paula@exemple.test', 'Une demande du cabinet vous attend dans votre espace']]);
      expect(sent[0]!.html).not.toContain('Tilleuls');
      // Read on the case without any author, and by its creditor in « Demandes ».
      const shown = caseDetail.parse((await call('officerA', 'GET', `/cases/${found.id}`)).body).creditorRequests;
      expect(shown).toEqual([expect.objectContaining({ id: asked!.id, topic: 'ADDRESS_CHECK', author: null, channel: 'SPACE', state: 'OPEN' })]);
      const portal = (await test.call('GET', '/partner/portal/requests', { as: 'partnerA' })).body as { items: { id: string }[] };
      expect(portal.items.map((item) => item.id)).toContain(asked!.id);
      // A colleague may not ask it.
      const byHand = await call('officerA', 'POST', `/cases/${found.id}/creditor-requests`, { topic: 'ADDRESS_CHECK', text: 'Adresse ?', accounts: 1 });
      expect(byHand.status).toBe(422);
      // Confirmed: withdrawn from the space, by nobody.
      const [returned] = await sendingsOf(found.id);
      expect((await confirm(found.id, returned!)).status).toBe(204);
      expect(await rows('SELECT state::text AS state, cancelled_by FROM creditor_requests WHERE id = $1', [asked!.id])).toEqual([
        { state: 'CANCELLED', cancelled_by: null },
      ]);
      const after = (await test.call('GET', '/partner/portal/requests', { as: 'partnerA' })).body as { items: { id: string }[] };
      expect(after.items.map((item) => item.id)).not.toContain(asked!.id);
    });

    it('asks nothing by itself of a creditor without any active account (question 340)', async () => {
      const found = await sentLetter('ltr_check_7');
      await comesBack('ltr_check_7', 'letter.wrong_address');
      expect(await held(found.id)).not.toBeNull();
      expect(await rows('SELECT 1 FROM creditor_requests WHERE case_id = $1', [found.id])).toEqual([]);
      expect(await rows("SELECT 1 FROM outbox WHERE name = 'creditor-request-auto' AND payload ->> 'case' = $1", [found.id])).toEqual([]);
    });

    it('fails a letter asked before the address came back, when it would leave', async () => {
      const found = await sentLetter('ltr_check_5');
      expect((await letter(found.id, 'FIRM')).status).toBe(204);
      await comesBack('ltr_check_5', 'letter.wrong_address');
      asked.splice(0);
      await worker.run();
      expect(asked.filter((call) => call.url === 'https://api.mysendingbox.fr/letters')).toEqual([]);
      expect(await lines(found.id)).toMatchObject([
        { template: 'FRIENDLY', status: 'SENT' },
        { template: 'FIRM', status: 'FAILED', failure: 'ADDRESS_TO_CHECK' },
      ]);
    });

    it('leaves the case out of a grouped sending, with its reason', async () => {
      const [creditor] = await rows<{ id: string }>(
        "INSERT INTO creditors (name, address, postal_code, city) VALUES ($1, '3 rue du Port', '13002', 'Marseille') RETURNING id",
        [`Retour ${reference}`],
      );
      const found = await made({ firstLetter: true, creditor: creditor!.id });
      await rows('UPDATE cases SET address_check_since = now(), address_check_sending = $2 WHERE id = $1', [found.id, randomUUID()]);
      expect((await composed('manager', { caseIds: null, filters: { creditor: creditor!.id, age: '60+' } })).body).toEqual({
        queued: 0,
        skipped: [{ id: found.id, reason: 'ADDRESS_TO_CHECK' }],
      });
      expect(await lines(found.id)).toEqual([]);
    });
  });
});

describe('the events of a letter', () => {
  it('give each fact on the date of its first event, a delivery winning over a return', () => {
    const at = (minute: number) => new Date(Date.UTC(2026, 10, 20, 9, minute));
    expect(trackOf([])).toEqual({});
    expect(
      trackOf([
        { name: 'letter.created', at: at(0) },
        { name: 'letter.accepted', at: at(1) },
      ]),
    ).toEqual({});
    expect(
      trackOf([
        { name: 'letter.in_transit', at: at(5) },
        { name: 'letter.sent', at: at(2) },
        { name: 'letter.lost', at: at(9) },
      ]),
    ).toEqual({
      posted: at(2),
      undelivered: { at: at(9), reason: 'LOST' },
    });
    expect(
      trackOf([
        { name: 'letter.sent', at: at(2) },
        { name: 'letter.returned_to_sender', at: at(4) },
        { name: 'letter.distributed', at: at(3) },
      ]),
    ).toEqual({
      posted: at(2),
      delivered: at(3),
    });
    // Nobody signed for it: a notice was left, then it was collected at the post office.
    expect(
      trackOf([
        { name: 'letter.waiting_to_be_withdrawn', at: at(5) },
        { name: 'letter.sent', at: at(2) },
        { name: 'letter.distributed', at: at(8) },
      ]),
    ).toEqual({
      posted: at(2),
      presented: at(5),
      delivered: at(8),
    });
  });
  it('name a letter from the event or the letter of a webhook, and nothing else', () => {
    const body = (value: unknown) => Buffer.from(JSON.stringify(value));
    expect(letterNamed(body({ event: { letter: 'SkyVo5yIZ' } }))).toBe('SkyVo5yIZ');
    expect(letterNamed(body({ letter: { _id: 'SkyVo5yIZ' } }))).toBe('SkyVo5yIZ');
    expect(letterNamed(body({ event: { letter: '../accounts' } }))).toBeNull();
    expect(letterNamed(Buffer.from('not json'))).toBeNull();
    expect(letterNamed(new Uint8Array())).toBeNull();
  });
});

describe('a document of a case posted as it is (« Envoyer » of Documents, question 210)', () => {
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\n%%EOF\n');
  /** A document of the case, kept by the storage of the tests. */
  const filed = async (caseId: string, options: { kind?: string; scan?: string; code?: boolean; bytes?: Buffer } = {}) => {
    const { kind = 'PDF', scan = 'CLEAN', code = false, bytes = PDF } = options;
    const file = await storageFor(test.config).put(bytes);
    const [found] = await rows<{ id: string }>(
      `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, scan_status, scanned_at, contains_access_code)
       SELECT id, creditor_id, 'EVIDENCE', $2::document_kind, 'Pièce', 'piece.pdf', $3, $4, $5, 'UPLOAD', $6::scan_status, CASE WHEN $6 = 'PENDING' THEN NULL ELSE now() END, $7
       FROM cases WHERE id = $1 RETURNING id`,
      [caseId, kind, file.key, file.size, file.sha256, scan, code],
    );
    return found!.id;
  };
  const send = (documentId: string, as = 'officerA') => call(as, 'POST', `/documents/${documentId}/send`);

  it('is refused with its reason: the document, then the case', async () => {
    const one = await made();
    expect((await send(await filed(one.id, { scan: 'PENDING' }))).body).toEqual({ code: 'NOT_SCANNED' });
    expect((await send(await filed(one.id, { code: true }))).body).toEqual({ code: 'CONTAINS_ACCESS_CODE' });
    expect((await send(await filed(one.id, { kind: 'PNG' }))).body).toEqual({ code: 'NOT_PDF' });
    // Another officer does not act on the case; nobody sees a document that does not exist.
    const mine = await filed(one.id);
    expect((await send(mine, 'officerB')).status).toBe(404);
    expect((await send(randomUUID())).status).toBe(404);
    const without = await made({ address: null });
    expect((await send(await filed(without.id))).body).toEqual({ code: 'NO_ADDRESS' });
    await rows("UPDATE cases SET status = 'DISPUTE' WHERE id = $1", [one.id]);
    expect((await send(mine)).body).toEqual({ code: 'CASE_DISPUTED' });
    expect(await lines(one.id)).toEqual([]);
  });

  it('leaves as a plain letter with the bytes of the document, one at a time per case', async () => {
    await storeKey('MYSENDINGBOX_TEST_API_KEY', 'test_0123456789');
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_document_1', mode: 'test' }) });
    const one = await made();
    const document = await filed(one.id);
    expect((await send(document)).status).toBe(204);
    // A letter of the case is still on its way.
    expect((await send(document)).body).toEqual({ code: 'REMINDER_PENDING' });
    const before = asked.length;
    await worker.run();
    expect(asked.length).toBe(before + 1);
    const posted = asked.at(-1)!;
    expect(posted.fields['postage_type']).toBe('prioritaire');
    expect(Buffer.from(await posted.file!.arrayBuffer())).toEqual(PDF);
    expect(await lines(one.id)).toEqual([
      { channel: 'LETTER', template: 'DOCUMENT', status: 'SENT', simulated: true, provider_ref: 'ltr_document_1', failure: null, document: true },
    ]);
    const [named] = await rows<{ document_id: string }>('SELECT document_id FROM sendings WHERE case_id = $1', [one.id]);
    expect(named!.document_id).toBe(document);
    // Never a first letter, and said in the history of the case.
    expect(await firstLetter(one.id)).toEqual({ reference: null, on: null });
    expect(await rows('SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = $2', [one.id, 'REMINDER_SENT'])).toEqual([
      { title: 'Document envoyé', detail: 'Courrier · document' },
    ]);
  });
  it('says in the history of the document why its letter failed afterwards', async () => {
    const one = await made();
    const document = await filed(one.id);
    expect((await send(document)).status).toBe(204);
    // The address went away between the request and the worker.
    await rows('UPDATE cases SET debtor_address = NULL WHERE id = $1', [one.id]);
    await worker.run();
    const history = await call('officerA', 'GET', `/documents/${document}/history`);
    expect((history.body as DocumentHistory).items.filter((item) => item.tone === 'danger')).toEqual([
      expect.objectContaining({
        title: 'Envoi par courrier échoué',
        detail: 'Motif : l’adresse postale du débiteur est incomplète, ou trop longue pour la fenêtre de l’enveloppe.',
      }),
    ]);
  });
});

describe('a letter that carries the access code (questions 112 and 118)', () => {
  /**
   * What the page of a letter gives to read: without its stylesheets, nor what it embeds as a `data:` URL. The fonts and the
   * logo of the charte are pages of base64, where the four letters of an access code turn up by chance.
   */
  const readable = (page: string) => page.replace(/<style\b[^>]*>[\s\S]*?<\/style>/giu, '').replace(/data:[\w/+.-]+;base64,[A-Za-z0-9+/=]+/gu, '');
  /** What the register of companies says of each SIRET it is asked about. */
  const register = new Map<string, Establishment>();
  const companies: CompanyRegister = (siret) => Promise.resolve(register.get(siret) ?? null);
  beforeAll(async () => {
    await worker.stop();
    worker = startMailWorker(test, { letters, realLetters: true, companies });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    await setFirm('letters', 'Production');
  });
  /** A case of a company with a SIRET, its code drawn, and what the register knows of that establishment. */
  const known = async (establishment: Partial<Establishment> | null) => {
    const found = await made();
    const [{ siren: number }] = (await rows<{ siren: string }>('SELECT siren FROM debtors WHERE id = $1', [found.debtor])) as [{ siren: string }];
    const siret = `${number}00012`;
    await rows('UPDATE cases SET debtor_siret = $2 WHERE id = $1', [found.id, siret]);
    if (establishment) register.set(siret, { siret, active: true, street: '14 AV DES TILLEULS', postalCode: '69003', city: 'LYON 3EME', ...establishment });
    const { code } = (await call('officerA', 'GET', `/cases/${found.id}/access-code`)).body as { code: string };
    return { ...found, siret, code };
  };
  const sent = async (caseId: string) => {
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: `ltr_live_${randomUUID()}`, mode: 'live' }) });
    asked.splice(0);
    worker.letterPages.splice(0);
    expect((await letter(caseId)).status).toBe(204);
    await worker.run();
    const [document] = await rows<{ id: string; contains_access_code: boolean }>(
      'SELECT d.id, d.contains_access_code FROM documents d JOIN sendings s ON s.document_id = d.id WHERE s.case_id = $1',
      [caseId],
    );
    return { document: document!, pages: worker.letterPages.splice(0), posted: Buffer.from(await asked[0]!.file!.arrayBuffer()) };
  };

  it('leaves with the code to an establishment the register knows at that address; the case keeps the copy without it', async () => {
    const found = await known({});
    const { document, pages, posted } = await sent(found.id);
    // Two letters written: the copy, then the original that leaves.
    expect(pages).toHaveLength(2);
    expect(readable(pages[0]!)).not.toContain(found.code);
    expect(readable(pages[1]!)).toContain(`<p class="access-code">Votre code d’accès <b>${found.code}</b></p>`);
    expect(document.contains_access_code).toBe(false);
    const [kept] = await rows<{ storage_key: string }>('SELECT storage_key FROM documents WHERE id = $1', [document.id]);
    expect(posted.equals(await storageFor(test.config).read(kept!.storage_key))).toBe(false);
    // Kept encrypted: the team never reads it, the Director alone opens it, noted in the audit.
    const [sealed] = await rows<{ pdf_cipher: Buffer }>('SELECT pdf_cipher FROM sealed_letters WHERE document_id = $1', [document.id]);
    expect(sealed!.pdf_cipher.includes(Buffer.from('%PDF'))).toBe(false);
    for (const as of ['officerA', 'manager']) expect((await test.call('GET', `/staff/documents/${document.id}/original`, { as })).status).toBe(403);
    const original = await test.call('GET', `/staff/documents/${document.id}/original`, { as: 'director' });
    expect(original.status).toBe(200);
    expect(original.headers.get('content-disposition')).toBe('attachment; filename="original.pdf"');
    expect(Buffer.from(original.body as Uint8Array).equals(posted)).toBe(true);
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'SEALED_LETTER_READ' AND entity_id = $1", [document.id])).toEqual([
      { actor_id: test.s.director },
    ]);
    // That there is one is said to the Director alone.
    const listed = async (as: string) =>
      ((await call(as, 'POST', '/documents/search?size=100', { query: '' })).body as { items: { id: string; sealedOriginal?: boolean }[] }).items.find(
        (item) => item.id === document.id,
      );
    expect((await listed('director'))?.sealedOriginal).toBe(true);
    expect((await listed('officerA'))?.sealedOriginal).toBeUndefined();
    const history = await call('director', 'GET', `/documents/${document.id}/history`);
    expect((history.body as DocumentHistory).items.map((item) => item.title)).toContain('Original avec code d’accès consulté');
    // It goes with what the case holds about the debtor.
    await rows('SELECT app.forget_case($1)', [found.id]);
    expect(await rows('SELECT 1 FROM sealed_letters WHERE case_id = $1', [found.id])).toEqual([]);
  });

  it('writes it in a formal notice, whose QR code opens the space with the identifier filled in (30/12/2026)', async () => {
    const found = await known({});
    await rows("UPDATE cases SET first_letter_reference = 'LR-2026-9001', first_letter_on = now()::date - 40 WHERE id = $1", [found.id]);
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: `ltr_live_${randomUUID()}`, mode: 'live' }) });
    worker.letterPages.splice(0);
    expect((await letter(found.id, 'FORMAL_NOTICE')).status).toBe(204);
    await worker.run();
    const pages = worker.letterPages.splice(0).map((page) => readable(page).replace(/\s+/gu, ' '));
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain(found.code);
    expect(pages[1]).toContain(`<p class="access-code">Votre code d’accès <b>${found.code}</b></p>`);
    for (const page of pages) {
      expect(page).toContain('votre identifiant est déjà rempli');
      expect(page).toContain('aria-label="QR code : ouvrir votre dossier en ligne"');
      expect(page).not.toContain('QR code de virement');
    }
    expect(await rows('SELECT channel FROM debtor_links WHERE case_id = $1', [found.id])).toEqual([{ channel: 'LETTER' }]);
  });

  it('writes it on the proposal of a plan too, never in the QR code that fills the identifier in (30/12/2026)', async () => {
    const found = await known({});
    const plan = randomUUID();
    await test.database.admin.query(`BEGIN; SET LOCAL session_replication_role = replica;
      INSERT INTO payment_plans (id, case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by)
        SELECT '${plan}', id, creditor_id, 1860000, 1, 'TRANSFER', now()::date + 30, 'WAITING_DEBTOR', 6, false, '${test.s.officerA}' FROM cases WHERE id = '${found.id}';
      INSERT INTO installments (case_id, creditor_id, plan_id, number, due_on, amount_cents)
        SELECT id, creditor_id, '${plan}', 1, now()::date + 30, 1860000 FROM cases WHERE id = '${found.id}';
      COMMIT;`);
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: `ltr_live_${randomUUID()}`, mode: 'live' }) });
    worker.letterPages.splice(0);
    expect(
      (
        await call('officerA', 'POST', '/documents/compose', {
          template: 'PAYMENT_PLAN',
          filters: null,
          expected: 1,
          caseIds: [found.id],
          channel: 'LETTER',
          delay: 8,
          months: 4,
          options: { table: true, pay: true, indemnity: true },
        })
      ).status,
    ).toBe(200);
    await worker.run();
    const pages = worker.letterPages.splice(0).map((page) => readable(page).replace(/\s+/gu, ' '));
    expect(pages).toHaveLength(2);
    expect(pages[0]).not.toContain(found.code);
    expect(pages[1]).toContain(`<p class="access-code">Votre code d’accès <b>${found.code}</b></p>`);
    expect(await rows('SELECT channel FROM debtor_links WHERE case_id = $1', [found.id])).toEqual([{ channel: 'LETTER' }]);
  });

  it('never carries it while the firm keeps « Test »: the letter posts nothing', async () => {
    await setFirm('letters', 'Test');
    const found = await known({});
    answer = () => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_test_code', mode: 'test' }) });
    asked.splice(0);
    worker.letterPages.splice(0);
    expect((await letter(found.id)).status).toBe(204);
    await worker.run();
    const pages = worker.letterPages.splice(0);
    expect(pages).toHaveLength(1);
    expect(readable(pages[0]!)).not.toContain(found.code);
    expect(await rows('SELECT 1 FROM sealed_letters WHERE case_id = $1', [found.id])).toEqual([]);
    await setFirm('letters', 'Production');
  });

  it('leaves without the code to any other address, a closed establishment or a company the register does not know', async () => {
    for (const establishment of [{ street: '9 RUE DE LA REPUBLIQUE' }, { postalCode: '69002' }, { city: 'VILLEURBANNE' }, { active: false }, null]) {
      const found = await known(establishment);
      const { document, pages } = await sent(found.id);
      expect(pages).toHaveLength(1);
      expect(readable(pages[0]!)).not.toContain(found.code);
      expect(await rows('SELECT 1 FROM sealed_letters WHERE document_id = $1', [document.id])).toEqual([]);
      expect((await test.call('GET', `/staff/documents/${document.id}/original`, { as: 'director' })).status).toBe(404);
    }
  });
});
