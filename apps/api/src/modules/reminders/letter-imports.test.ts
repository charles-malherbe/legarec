import { caseExchangeList, caseDetail, letterImports } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { LETTERS_PAGE, MySendingBoxClient, type FormClient, type ProofClient } from '../../letters/mysendingbox';
import { ProviderRefused } from '../../emails/resend';
import { dayOf, startOfDay } from '../../platform/format';
import { Vault } from '../vault/vault';

let test: TestApp;
let worker: MailWorker;
let reference = 81_000;
let siren = 563_200_000;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const call = (as: string, method: string, path: string, body?: unknown) =>
  test.call(method, `/staff${path}`, { as, body, headers: method === 'GET' ? {} : { 'idempotency-key': randomUUID() } });
const storeKey = async (name: string, value: string) => {
  await rows('DELETE FROM vault_secrets WHERE name = $1', [name]);
  const id = randomUUID();
  await rows('INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, $2, $3)', [id, name, new Vault(test.config).seal(id, value)]);
};
const ago = (days: number) => new Date(Date.now() - days * 86_400_000);
/** « 05/12/2026 », in Paris. */
const shown = (at: Date) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric' }).format(at);
const SINCE = dayOf(ago(365));

/** A case of the creditor A at a postal code, for a company or for a person, held by `officer` (nobody by default). */
const made = async (
  name: string,
  postalCode: string,
  officer: string | null = null,
  kind: 'COMPANY' | 'INDIVIDUAL' = 'COMPANY',
  address = '1 rue de la Paix',
) => {
  reference += 1;
  const [debtor] = await rows<{ id: string }>('INSERT INTO debtors (kind, name, siren) VALUES ($1, $2, $3) RETURNING id', [
    kind,
    name,
    kind === 'COMPANY' ? String((siren += 1)) : null,
  ]);
  const [found] = await rows<{ id: string }>(
    `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, debtor_address, debtor_postal_code, debtor_city)
     VALUES ($1, $2, $3, $4, 'REMINDER', $6, $5, 'Ville') RETURNING id`,
    [`LGR-2026-${reference}`, test.s.creditorA, debtor!.id, officer, postalCode, address],
  );
  return found!.id;
};
const imported = (ref: string) =>
  rows<{ id: string; status: string; case_id: string | null; automatic: boolean; simulated: boolean; sending_id: string | null }>(
    'SELECT id, status::text, case_id, automatic, simulated, sending_id FROM letter_imports WHERE provider_ref = $1',
    [ref],
  );
const sendingsOf = (caseId: string) =>
  rows<{
    channel: string;
    template: string;
    status: string;
    simulated: boolean;
    tracking_number: string | null;
    created: string;
    sent: string;
    confirmed: string | null;
    delivered: string | null;
    document: boolean;
  }>(
    `SELECT channel::text, template, status::text, simulated, tracking_number, created_at::text AS created, sent_at::text AS sent,
       confirmed_at::text AS confirmed, delivered_at::text AS delivered, document_id IS NOT NULL AS document
     FROM sendings WHERE case_id = $1 ORDER BY created_at`,
    [caseId],
  );
const historyOf = (caseId: string, kind: string) =>
  rows<{ title: string; detail: string }>('SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = $2 ORDER BY occurred_at', [caseId, kind]);
const tasks = (name: string) => rows<{ n: number }>('SELECT count(*)::int AS n FROM outbox WHERE name = $1', [name]).then((found) => found[0]!.n);

/** MySendingBox as these tests see it: the letters of the account, a page at a time, and each one read alone. */
type Raw = Record<string, unknown> & { _id: string };
let account: Raw[] = [];
/** What a letter read alone adds: its signed file and its proofs. */
const details = new Map<string, Raw>();
const asked: { url: string; headers: Record<string, string> }[] = [];
const letters: FormClient = (url, init) => {
  asked.push({ url, headers: init.headers });
  const link = new URL(url);
  if (link.pathname === '/letters') {
    const offset = Number(link.searchParams.get('offset'));
    const limit = Number(link.searchParams.get('limit'));
    return Promise.resolve({ status: 200, json: () => Promise.resolve({ info: { count: account.length }, letters: account.slice(offset, offset + limit) }) });
  }
  const ref = link.pathname.split('/').at(-1);
  const found = account.find((letter) => letter._id === ref);
  return Promise.resolve(
    found ? { status: 200, json: () => Promise.resolve({ ...found, ...details.get(found._id) }) } : { status: 404, json: () => Promise.resolve({}) },
  );
};
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const proofsAsked: string[] = [];
const proofs: ProofClient = (url) => {
  proofsAsked.push(url);
  return Promise.resolve(new Response(PDF, { status: 200, headers: { 'content-type': 'application/pdf' } }));
};
const signed = (name: string) => `https://lifebot.s3.amazonaws.com/letters/${name}.pdf?X-Amz-Signature=0123abcd`;

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, { letters, proofs });
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the list of the letters of MySendingBox', () => {
  const client = (answer: () => Promise<{ status: number; json(): Promise<unknown> }>) => {
    const seen: string[] = [];
    return {
      seen,
      client: new MySendingBoxClient((url, init) => {
        seen.push(`${url} ${init.headers.authorization}`);
        return answer();
      }),
    };
  };
  const page = { since: new Date('2026-01-01T00:00:00Z'), offset: 100, limit: 100 };

  it('asks the live letters from a day, a page at a time, and keeps of each one only what an import needs', async () => {
    const { client: mysendingbox, seen } = client(() =>
      Promise.resolve({
        status: 200,
        json: () =>
          Promise.resolve({
            letters: [
              {
                _id: 'ltr_1',
                mode: 'live',
                postage_type: 'lrar',
                created_at: '2026-03-02T09:15:00.000Z',
                tracking_number: '1a 2345 6789 012',
                to: {
                  name: `  Menuiserie\u0007 Arnal ${'x'.repeat(60)}`,
                  address_line1: '18 chemin des Scieurs',
                  address_postalcode: '38500',
                  address_city: 'Voiron',
                },
                events: [
                  { name: 'letter.sent', created_at: '2026-03-02T18:00:00.000Z' },
                  { name: 'distributed', created_at: '2026-03-04T10:00:00.000Z' },
                ],
                metadata: {},
                file: 'file_0123',
              },
              {
                _id: 'ltr_2',
                mode: 'live',
                postage_type: 'ecopli',
                created_at: '2026-03-01T09:15:00.000Z',
                to: { company: 'Garage Valmont' },
                tracking_number: 'X',
              },
              { _id: 'ltr_3', mode: 'live', postage_type: 'prioritaire', created_at: '2026-02-01T09:15:00.000Z', metadata: { sending_id: 'f00' } },
              { _id: 'ltr_4', mode: 'live', postage_type: 'ere', created_at: '2026-02-01T09:15:00.000Z' },
              { _id: 'ltr 5', mode: 'live', postage_type: 'lr', created_at: '2026-02-01T09:15:00.000Z' },
              { _id: 'ltr_6', mode: 'live', postage_type: 'lr', created_at: 'hier' },
            ],
          }),
      }),
    );
    const read = await mysendingbox.list('live_abcdefghij', page);
    expect(seen).toEqual([
      `https://api.mysendingbox.fr/letters?offset=100&limit=100&mode=live&channel=paper&created_at%5Bgte%5D=2026-01-01T00%3A00%3A00.000Z Basic ${Buffer.from('live_abcdefghij:').toString('base64')}`,
    ]);
    // Six held by the page: the next one is asked from there, whatever MySendingBox gives at most.
    expect([read.read, read.first]).toEqual([6, 'ltr_1']);
    expect(read.letters).toEqual([
      {
        ref: 'ltr_1',
        live: true,
        createdAt: new Date('2026-03-02T09:15:00.000Z'),
        postage: 'REGISTERED_LETTER',
        recipient: { name: `Menuiserie Arnal ${'x'.repeat(28)}`, company: null, line: '18 chemin des Scieurs', postalCode: '38500', city: 'Voiron' },
        trackingNumber: '1A23456789012',
        deliveredAt: new Date('2026-03-04T10:00:00.000Z'),
        fromLegarec: false,
      },
      {
        ref: 'ltr_2',
        live: true,
        createdAt: new Date('2026-03-01T09:15:00.000Z'),
        postage: 'LETTER',
        recipient: { name: 'Garage Valmont', company: null, line: null, postalCode: null, city: null },
        trackingNumber: null,
        deliveredAt: null,
        fromLegarec: false,
      },
      expect.objectContaining({ ref: 'ltr_3', fromLegarec: true }),
    ]);
    expect(read.letters[0]!.recipient.name).toHaveLength(45);
  });

  it('says how many a page held and which came first, and reads `data` or a bare list as well', async () => {
    const full = Array.from({ length: LETTERS_PAGE }, (_, index) => ({
      _id: `ltr_${index}`,
      mode: 'test',
      postage_type: 'ecopli',
      created_at: '2026-03-01T09:15:00Z',
    }));
    for (const body of [{ data: full }, full]) {
      const { client: mysendingbox } = client(() => Promise.resolve({ status: 200, json: () => Promise.resolve(body) }));
      const read = await mysendingbox.list('k', { ...page, offset: 0 });
      expect([read.read, read.first]).toEqual([LETTERS_PAGE, 'ltr_0']);
      expect(read.letters).toHaveLength(LETTERS_PAGE);
      expect(read.letters[0]!.live).toBe(false);
    }
  });

  it('fails without ever saying what MySendingBox answered', async () => {
    const answers: [() => Promise<{ status: number; json(): Promise<unknown> }>, unknown][] = [
      [() => Promise.resolve({ status: 401, json: () => Promise.resolve({ error: 'Menuiserie Arnal' }) }), new ProviderRefused('PROVIDER_KEY_REFUSED')],
      [() => Promise.resolve({ status: 429, json: () => Promise.resolve({}) }), new ProviderRefused('PROVIDER_BUSY')],
      [() => Promise.resolve({ status: 500, json: () => Promise.resolve({}) }), new Error('PROVIDER_FAILED')],
      [() => Promise.resolve({ status: 200, json: () => Promise.resolve({ letters: 'Menuiserie Arnal' }) }), new Error('PROVIDER_FAILED')],
      [() => Promise.resolve({ status: 200, json: () => Promise.reject(new Error('Menuiserie Arnal')) }), new Error('PROVIDER_FAILED')],
      [() => Promise.reject(new Error('Menuiserie Arnal')), new Error('PROVIDER_UNREACHABLE')],
    ];
    for (const [answer, failure] of answers) await expect(client(answer).client.list('k', page)).rejects.toThrow(failure as Error);
  });

  it('gives the signed link of a letter read alone, on the hosts of MySendingBox only', async () => {
    for (const [file, link] of [
      [signed('ltr_1'), signed('ltr_1')],
      [{ url: 'https://api.mysendingbox.fr/files/ltr_1.pdf' }, 'https://api.mysendingbox.fr/files/ltr_1.pdf'],
      ['file_0123', null],
      ['https://example.org/ltr_1.pdf', null],
      ['http://lifebot.s3.amazonaws.com/letters/ltr_1.pdf', null],
    ] as const) {
      const { client: mysendingbox } = client(() => Promise.resolve({ status: 200, json: () => Promise.resolve({ _id: 'ltr_1', mode: 'live', file }) }));
      expect((await mysendingbox.read('k', 'ltr_1'))?.file).toBe(link);
    }
  });
});

describe('outside « Production » (Paramètres techniques › Courriers)', () => {
  let batiplus = '';
  let valmont = '';
  beforeAll(async () => {
    batiplus = await made('Bâtiplus', '69007');
    valmont = await made('Garage Valmont', '69007');
  });

  it('reads letters made up, matches the one case of that name and postal code, and adds nothing twice', async () => {
    asked.splice(0);
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    expect(await rows("SELECT entity_type, params FROM audit_log WHERE action = 'LETTERS_IMPORT_ASKED'")).toEqual([
      { entity_type: null, params: { since: SINCE } },
    ]);
    // Asked: the page says so before the worker reads anything.
    const runOf = async (as = 'manager') => letterImports.parse((await call(as, 'GET', '/letters/imports')).body).run;
    expect(await runOf()).toMatchObject({ state: 'ASKED', since: shown(startOfDay(SINCE)), finishedAt: null, read: 0, added: 0, matched: 0, failure: null });
    await worker.run();
    // Done: three read, three new, one matched by the import itself; the Director reads it too.
    expect(await runOf('director')).toMatchObject({
      state: 'DONE',
      read: 3,
      added: 3,
      matched: 1,
      failure: null,
      finishedAt: expect.stringMatching(/^\d{2}\/\d{2}\/\d{4} à \d{2}:\d{2}$/u),
    });
    // Nothing asked of MySendingBox.
    expect(asked).toEqual([]);
    const [matched] = await imported('sim_import_batiplus');
    expect(matched).toMatchObject({ status: 'MATCHED', case_id: batiplus, automatic: true, simulated: true });
    expect(await imported('sim_import_valmont')).toMatchObject([{ status: 'PENDING', case_id: null, automatic: false }]);
    expect(await imported('sim_import_transports')).toMatchObject([{ status: 'PENDING' }]);
    // A line sent on its own day, that says it is simulated: neither number nor delivery.
    const [line] = await sendingsOf(batiplus);
    expect(line).toMatchObject({ channel: 'REGISTERED_LETTER', template: 'IMPORTED', status: 'SENT', simulated: true, tracking_number: null, delivered: null });
    expect(line!.created).toBe(line!.sent);
    const [{ sent_at: sentAt }] = (await rows<{ sent_at: Date }>('SELECT sent_at FROM letter_imports WHERE provider_ref = $1', ['sim_import_batiplus'])) as [
      { sent_at: Date },
    ];
    expect(new Date(line!.sent).getTime()).toBe(sentAt.getTime());
    expect(await historyOf(batiplus, 'LETTER_IMPORTED')).toEqual([
      { title: 'Courrier importé de MySendingBox', detail: `Courrier recommandé · envoyé le ${shown(sentAt)} · rattaché automatiquement` },
    ]);
    // Never the first letter of its case (question 451), and nothing asked of MySendingBox for a letter made up.
    expect(await rows('SELECT first_letter_reference, first_letter_on FROM cases WHERE id = $1', [batiplus])).toEqual([
      { first_letter_reference: null, first_letter_on: null },
    ]);
    expect(await tasks('imported-letter')).toBe(0);
    // Asked again: nothing new, and the page says so.
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await rows<{ n: number }>('SELECT count(*)::int AS n FROM letter_imports')).toEqual([{ n: 3 }]);
    expect(await runOf()).toMatchObject({ state: 'DONE', read: 3, added: 0, matched: 0 });
    expect(await sendingsOf(batiplus)).toHaveLength(1);
    // Counts only in the journal: neither a name nor an address.
    for (const entry of test.logs) expect(entry).not.toMatch(/BATIPLUS|Valmont|Transports|Artisans|Jaurès/u);
    expect(test.logs.some((entry) => entry.includes('"kind":"letter-import"') && entry.includes('"count":1'))).toBe(true);
  });

  it('lists those waiting, the most recent first, with the cases of the same postal code the caller acts on', async () => {
    const answer = await call('manager', 'GET', '/letters/imports');
    expect(answer.status).toBe(200);
    const list = letterImports.parse(answer.body);
    expect(list.total).toBe(2);
    expect(list.items.map((item) => [item.recipient, item.postalCode, item.channel, item.simulated])).toEqual([
      ['Ets Valmont', '69007', 'LETTER', true],
      ['Société Nouvelle de Transports', '75019', 'REGISTERED_LETTER', true],
    ]);
    // The closest name first.
    expect(list.items[0]!.suggestions.map((item) => item.id)).toEqual([valmont, batiplus]);
    expect(list.items[1]!.suggestions).toEqual([]);
    // The Director reads them all, and is offered his own cases only; the Developer (19/12/2026) the cases he acts on, never
    // a Director's; whoever else is refused, and a liar sees nothing.
    expect(letterImports.parse((await call('director', 'GET', '/letters/imports')).body).items[0]!.suggestions).toEqual([]);
    expect(letterImports.parse((await call('developerAlone', 'GET', '/letters/imports')).body).items[0]!.suggestions.map((item) => item.id)).toEqual([
      valmont,
      batiplus,
    ]);
    expect((await call('officerA', 'GET', '/letters/imports')).status).toBe(403);
    expect((await call('liar', 'GET', '/letters/imports')).body).toEqual({ items: [], total: 0, run: null });
    expect((await call('liar', 'POST', '/letters/imports', { since: SINCE })).status).toBe(403);
    // Never a day to come, nor before MySendingBox.
    for (const since of [dayOf(new Date(Date.now() + 2 * 86_400_000)), '2014-12-31', '13/12/2026'])
      expect((await call('manager', 'POST', '/letters/imports', { since })).status).toBe(422);
  });

  it('shows the matched letter in Suivi des courriers with its import, for whoever may dissociate it', async () => {
    const exchanges = async (as: string) =>
      caseExchangeList
        .parse((await call(as, 'POST', '/cases/exchanges?channel=POSTAL&direction=OUT&period=all', { query: '' })).body)
        .items.filter((item) => item.caseId === batiplus);
    const [matched] = await imported('sim_import_batiplus');
    expect(await exchanges('manager')).toEqual([
      expect.objectContaining({
        channel: 'REGISTERED_LETTER',
        title: 'Courrier recommandé importé de MySendingBox',
        provider: 'MYSENDINGBOX',
        imported: true,
        importId: matched!.id,
      }),
    ]);
    // The Director reads it, but does not act on that case: no « Dissocier ».
    const [seen] = await exchanges('director');
    expect(seen).toMatchObject({ imported: true });
    expect(seen).not.toHaveProperty('importId');
    expect((await call('director', 'DELETE', `/letters/imports/${matched!.id}/case`)).status).toBe(403);
  });
});

describe('in « Production »', () => {
  let arnal = '';
  let durandOne = '';
  let durandTwo = '';
  const filler = (index: number): Raw =>
    index % 2
      ? { _id: `ltr_ere_${index}`, mode: 'live', postage_type: 'ere', created_at: ago(30).toISOString() }
      : { _id: `ltr_own_${index}`, mode: 'live', postage_type: 'lrar', created_at: ago(30).toISOString(), metadata: { sending_id: randomUUID() } };
  const sent = ago(40);
  const distributed = ago(37);

  beforeAll(async () => {
    await worker.stop();
    worker = startMailWorker(test, { letters, proofs, realLetters: true });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    arnal = await made('Menuiserie Arnal', '38500');
    durandOne = await made('Paul Durand', '75011', null, 'INDIVIDUAL');
    durandTwo = await made('Paul Durand', '75011', null, 'INDIVIDUAL');
    account = [
      ...Array.from({ length: LETTERS_PAGE }, (_, index) => filler(index)),
      {
        _id: 'ltr_arnal',
        mode: 'live',
        postage_type: 'lrar',
        created_at: sent.toISOString(),
        tracking_number: '1A12345678901',
        to: { name: 'SARL Menuiserie Arnal', address_line1: '18 chemin des Scieurs', address_postalcode: '38 500', address_city: 'Voiron' },
        events: [
          { name: 'letter.created', created_at: sent.toISOString() },
          { name: 'letter.sent', created_at: new Date(sent.getTime() + 3_600_000).toISOString() },
          { name: 'letter.distributed', created_at: distributed.toISOString() },
        ],
        metadata: {},
        file: 'file_arnal',
      },
      {
        _id: 'ltr_durand',
        mode: 'live',
        postage_type: 'ecopli',
        created_at: ago(20).toISOString(),
        to: { name: 'M. Paul Durand', address_line1: '3 rue des Lilas', address_postalcode: '75011', address_city: 'Paris' },
        events: [{ name: 'letter.sent', created_at: ago(20).toISOString() }],
        file: 'file_durand',
      },
      {
        _id: 'ltr_test_mode',
        mode: 'test',
        postage_type: 'lrar',
        created_at: ago(10).toISOString(),
        to: { name: 'Menuiserie Arnal', address_postalcode: '38500' },
      },
    ];
    details.set('ltr_arnal', {
      _id: 'ltr_arnal',
      file: signed('arnal'),
      filing_proof: { url: signed('arnal-filing') },
      delivery_proof: { url: signed('arnal-ack') },
      events: [
        { name: 'letter.sent', created_at: new Date(sent.getTime() + 3_600_000).toISOString() },
        { name: 'letter.distributed', created_at: distributed.toISOString() },
        { name: 'letter.delivery_proof', created_at: ago(36).toISOString() },
      ],
    });
    details.set('ltr_durand', { _id: 'ltr_durand', file: { url: signed('durand') } });
  });

  it('reads the live letters a page at a time, leaves those of Legarec, and matches by name and postal code', async () => {
    asked.splice(0);
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    const pages = asked.filter((entry) => new URL(entry.url).pathname === '/letters').map((entry) => new URL(entry.url).searchParams);
    // Until a page holds nothing.
    expect(pages.map((query) => [query.get('offset'), query.get('limit'), query.get('mode'), query.get('channel'), query.get('created_at[gte]')])).toEqual([
      ['0', '100', 'live', 'paper', startOfDay(SINCE).toISOString()],
      ['100', '100', 'live', 'paper', startOfDay(SINCE).toISOString()],
      ['103', '100', 'live', 'paper', startOfDay(SINCE).toISOString()],
    ]);
    expect(asked[0]!.headers.authorization).toBe(`Basic ${Buffer.from('live_abcdefghij:').toString('base64')}`);
    expect(await rows<{ ref: string }>('SELECT provider_ref AS ref FROM letter_imports WHERE NOT simulated ORDER BY provider_ref')).toEqual([
      { ref: 'ltr_arnal' },
      { ref: 'ltr_durand' },
    ]);
    expect(await imported('ltr_arnal')).toMatchObject([{ status: 'MATCHED', case_id: arnal, automatic: true, simulated: false }]);
    // Two cases of that name and postal code: a person chooses.
    expect(await imported('ltr_durand')).toMatchObject([{ status: 'PENDING' }]);
    // Sent on its own day, posted and delivered as MySendingBox said, with its number.
    expect(await sendingsOf(arnal)).toMatchObject([
      { channel: 'REGISTERED_LETTER', template: 'IMPORTED', simulated: false, tracking_number: '1A12345678901', document: false },
    ]);
    const [line] = await sendingsOf(arnal);
    expect([line!.created, line!.sent, line!.confirmed].map((at) => new Date(at!).getTime())).toEqual([sent.getTime(), sent.getTime(), sent.getTime()]);
    expect(new Date(line!.delivered!).getTime()).toBe(distributed.getTime());
    expect(await tasks('imported-letter')).toBe(1);
  });

  it('then keeps the letter and its proofs in the documents of the case, read by ClamAV, as the letters of Legarec', async () => {
    proofsAsked.splice(0);
    await worker.run();
    await worker.run();
    expect(proofsAsked.sort()).toEqual([signed('arnal'), signed('arnal-ack'), signed('arnal-filing')].sort());
    const documents = await rows<{ category: string; title: string; name: string; source: string; scan: string }>(
      `SELECT d.category::text, d.title, d.original_name AS name, d.source::text, d.scan_status::text AS scan FROM documents d WHERE d.case_id = $1 ORDER BY d.title`,
      [arnal],
    );
    expect(documents).toEqual([
      {
        category: 'EVIDENCE',
        title: 'AR signé · Courrier recommandé importé de MySendingBox',
        name: `ar-signe-${dayOf(new Date())}.pdf`,
        source: 'PROVIDER',
        scan: 'CLEAN',
      },
      {
        category: 'REMINDER_LETTER',
        title: 'Courrier recommandé importé de MySendingBox',
        name: `courrier-${dayOf(sent)}.pdf`,
        source: 'PROVIDER',
        scan: 'CLEAN',
      },
      {
        category: 'EVIDENCE',
        title: 'Preuve de dépôt · Courrier recommandé importé de MySendingBox',
        name: `preuve-depot-${dayOf(new Date())}.pdf`,
        source: 'PROVIDER',
        scan: 'CLEAN',
      },
    ]);
    expect(await sendingsOf(arnal)).toMatchObject([{ document: true }]);
    // Delivered when it was matched: the history does not say it twice.
    expect(await historyOf(arnal, 'REMINDER_DELIVERED')).toEqual([]);
    const exchange = caseDetail.parse((await call('manager', 'GET', `/cases/${arnal}`)).body).exchanges.find((item) => item.imported);
    expect(exchange).toMatchObject({ title: 'Courrier recommandé importé de MySendingBox', delivery: 'ACKNOWLEDGED', imported: true });
    // Run again: nothing is downloaded twice.
    proofsAsked.splice(0);
    await rows(
      "INSERT INTO outbox (queue, name, payload, actor_kind, actor_id, acting_for) SELECT queue, name, payload, actor_kind, actor_id, acting_for FROM outbox WHERE name = 'imported-letter'",
    );
    await worker.run();
    expect(await rows("SELECT count(*)::int AS n FROM outbox WHERE name = 'imported-letter' AND done_at IS NOT NULL")).toEqual([{ n: 2 }]);
    expect(proofsAsked).toEqual([]);
    for (const entry of test.logs) expect(entry).not.toMatch(/lifebot|X-Amz-Signature|0123abcd|Arnal|Scieurs/u);
  });

  it('never takes again a letter that is a line of Legarec, nor one of the other mode', async () => {
    // Its import forgotten, its line stays: read again, it is known.
    await rows("DELETE FROM letter_imports WHERE provider_ref = 'ltr_arnal'");
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_arnal')).toEqual([]);
    expect(await imported('ltr_test_mode')).toEqual([]);
  });

  it('is matched by hand on a case one acts on, dissociated with its files, and matched again', async () => {
    const [waiting] = await imported('ltr_durand');
    const path = `/letters/imports/${waiting!.id}`;
    // A case the manager does not read, one the Director reads without acting on it.
    expect((await call('manager', 'PUT', path, { caseId: test.s.cases.ofDirector })).status).toBe(404);
    expect((await call('director', 'PUT', path, { caseId: durandOne })).status).toBe(403);
    expect((await call('manager', 'PUT', path, { caseId: durandOne, ignored: true })).status).toBe(422);
    expect((await call('manager', 'PUT', path, { caseId: durandOne })).status).toBe(204);
    expect((await call('manager', 'PUT', path, { caseId: durandTwo })).status).toBe(409);
    expect(await imported('ltr_durand')).toMatchObject([{ status: 'MATCHED', case_id: durandOne, automatic: false }]);
    expect(await rows("SELECT entity_type, entity_id, params FROM audit_log WHERE action = 'LETTER_IMPORT_MATCHED'")).toEqual([
      { entity_type: 'case', entity_id: durandOne, params: { letterImport: waiting!.id } },
    ]);
    expect(await sendingsOf(durandOne)).toMatchObject([{ channel: 'LETTER', template: 'IMPORTED', tracking_number: null, confirmed: null }]);
    expect(await historyOf(durandOne, 'LETTER_IMPORTED')).toEqual([
      { title: 'Courrier importé de MySendingBox', detail: `Courrier simple · envoyé le ${shown(ago(20))}` },
    ]);
    await worker.run();
    await worker.run();
    const [kept] = await rows<{ id: string }>('SELECT document_id AS id FROM sendings WHERE case_id = $1', [durandOne]);
    expect(kept!.id).toBeTruthy();
    // « Dissocier »: the line goes with its file, the letter waits again.
    expect((await call('manager', 'DELETE', `${path}/case`)).status).toBe(204);
    expect((await call('manager', 'DELETE', `${path}/case`)).status).toBe(409);
    expect(await sendingsOf(durandOne)).toEqual([]);
    expect(await rows('SELECT title, original_name, purged_at IS NOT NULL AS purged FROM documents WHERE id = $1', [kept!.id])).toEqual([
      { title: 'Pièce supprimée', original_name: 'piece-supprimee', purged: true },
    ]);
    expect(await imported('ltr_durand')).toMatchObject([{ status: 'PENDING', case_id: null, sending_id: null, automatic: false }]);
    expect(await historyOf(durandOne, 'LETTER_IMPORT_UNMATCHED')).toEqual([
      { title: 'Courrier importé dissocié', detail: `Courrier simple · envoyé le ${shown(ago(20))} · retiré du dossier avec ses pièces` },
    ]);
    expect(await rows("SELECT entity_id FROM audit_log WHERE action = 'LETTER_IMPORT_UNMATCHED'")).toEqual([{ entity_id: durandOne }]);
    // « Annuler »: matched again, with the other case this time.
    expect((await call('manager', 'PUT', path, { caseId: durandTwo })).status).toBe(204);
    expect(await sendingsOf(durandTwo)).toHaveLength(1);
  });

  it('is ignored, then taken back among those to match', async () => {
    await rows(
      "INSERT INTO letter_imports (provider_ref, sent_at, postage, recipient_name, imported_by) VALUES ('ltr_ignored', now() - interval '3 days', 'LETTER', 'Inconnu', $1)",
      [test.s.manager],
    );
    const [waiting] = await imported('ltr_ignored');
    const path = `/letters/imports/${waiting!.id}`;
    const listed = async () => letterImports.parse((await call('manager', 'GET', '/letters/imports')).body).items.some((item) => item.id === waiting!.id);
    expect(await listed()).toBe(true);
    expect((await call('manager', 'PUT', path, { ignored: true })).status).toBe(204);
    expect(await listed()).toBe(false);
    expect((await call('manager', 'PUT', path, { ignored: true })).status).toBe(409);
    expect((await call('manager', 'PUT', path, { caseId: durandOne })).status).toBe(409);
    expect((await call('developer', 'PUT', path, { ignored: false })).status).toBe(204);
    expect(await listed()).toBe(true);
    expect((await call('manager', 'PUT', `/letters/imports/${randomUUID()}`, { ignored: true })).status).toBe(404);
    expect((await call('officerA', 'PUT', path, { ignored: true })).status).toBe(403);
    expect(
      (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at', [waiting!.id])).map((row) => row.action),
    ).toEqual(['LETTER_IMPORT_IGNORED', 'LETTER_IMPORT_RESTORED']);
  });
});

describe('in production, the letters of Legarec still in test mode (13/12/2026)', () => {
  let laporte = '';
  const runOf = async () => letterImports.parse((await call('manager', 'GET', '/letters/imports')).body).run;
  /** MySendingBox that gives ten letters a page at most, whatever is asked, and refuses one key. */
  const capped: FormClient = (url, init) => {
    const link = new URL(url);
    if (link.pathname !== '/letters') return letters(url, init);
    asked.push({ url, headers: init.headers });
    if (init.headers.authorization === `Basic ${Buffer.from('live_refused:').toString('base64')}`)
      return Promise.resolve({ status: 401, json: () => Promise.resolve({ error: 'Imprimerie Laporte' }) });
    const offset = Number(link.searchParams.get('offset'));
    return Promise.resolve({ status: 200, json: () => Promise.resolve({ info: { count: 10 }, letters: account.slice(offset, offset + 10) }) });
  };

  beforeAll(async () => {
    await worker.stop();
    // Production, the letters of Legarec still in test mode: reading the account sends nothing, the import reads it all the same.
    worker = startMailWorker(test, { letters: capped, proofs, production: true });
    laporte = await made('Imprimerie Laporte', '33000');
    account = [
      ...Array.from({ length: 25 }, (_, index) => ({
        _id: `ltr_own_late_${index}`,
        mode: 'live',
        postage_type: 'lrar',
        created_at: ago(5).toISOString(),
        metadata: { sending_id: randomUUID() },
      })),
      {
        _id: 'ltr_laporte',
        mode: 'live',
        postage_type: 'prioritaire',
        created_at: ago(4).toISOString(),
        to: { name: 'Imprimerie Laporte', address_line1: '2 cours Victor Hugo', address_postalcode: '33000', address_city: 'Bordeaux' },
        events: [{ name: 'letter.sent', created_at: ago(4).toISOString() }],
      },
    ];
    details.set('ltr_laporte', { _id: 'ltr_laporte', file: { url: signed('laporte') } });
  });

  it('reads the account itself with the live key, until a page holds nothing, and files the letter', async () => {
    asked.splice(0);
    proofsAsked.splice(0);
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    // Ten a page, as MySendingBox gives them: asked again from what each page held.
    const pages = asked.filter((entry) => new URL(entry.url).pathname === '/letters').map((entry) => new URL(entry.url).searchParams.get('offset'));
    expect(pages).toEqual(['0', '10', '20', '26']);
    expect(asked.every((entry) => entry.headers.authorization === `Basic ${Buffer.from('live_abcdefghij:').toString('base64')}`)).toBe(true);
    expect(await imported('ltr_laporte')).toMatchObject([{ status: 'MATCHED', case_id: laporte, automatic: true, simulated: false }]);
    expect(await runOf()).toMatchObject({ state: 'DONE', read: 1, added: 1, matched: 1, failure: null });
    // The letter itself, read with the live key too.
    await worker.run();
    await worker.run();
    expect(proofsAsked).toEqual([signed('laporte')]);
    expect(await sendingsOf(laporte)).toMatchObject([{ template: 'IMPORTED', simulated: false, document: true }]);
  });

  it('says why it failed: no live key, or a key MySendingBox refuses, never what it answered', async () => {
    await rows('DELETE FROM vault_secrets WHERE name = $1', ['MYSENDINGBOX_API_KEY']);
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await runOf()).toMatchObject({ state: 'FAILED', failure: 'NO_PROVIDER_KEY', finishedAt: expect.any(String) });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_refused');
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await runOf()).toMatchObject({ state: 'FAILED', failure: 'PROVIDER_KEY_REFUSED', read: 0 });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    for (const entry of test.logs) expect(entry).not.toMatch(/Laporte|Victor Hugo/u);
  });

  it('says an import stalled once asked or running for over an hour, and one ended stays as it ended', async () => {
    await rows('DELETE FROM letter_import_runs');
    await rows("INSERT INTO letter_import_runs (since, status, asked_by, asked_at) VALUES ($1, 'RUNNING', $2, now() - interval '2 hours')", [
      SINCE,
      test.s.manager,
    ]);
    expect(await runOf()).toMatchObject({ state: 'STALLED', finishedAt: null });
    await rows("UPDATE letter_import_runs SET status = 'DONE', finished_at = now()");
    expect(await runOf()).toMatchObject({ state: 'DONE' });
    // Written by the worker in the name of who asked, forward only: an import ended is never taken back.
    const [run] = await rows<{ id: string }>('SELECT id FROM letter_import_runs');
    await rows("INSERT INTO outbox (queue, name, payload, actor_kind, actor_id) VALUES ('letter', 'import-letters', $1, 'STAFF', $2)", [
      { since: SINCE, run: run!.id },
      test.s.manager,
    ]);
    await worker.run();
    expect(await rows('SELECT status::text FROM letter_import_runs')).toEqual([{ status: 'DONE' }]);
  });

  it('drops the letters made up that nobody matched, as its migration does, and keeps one matched with its case', async () => {
    await rows(
      "INSERT INTO letter_imports (provider_ref, sent_at, postage, recipient_name, simulated, imported_by) VALUES ('sim_left', now(), 'LETTER', 'Inventé', true, $1)",
      [test.s.manager],
    );
    const cleanup = readFileSync(new URL('../../../prisma/migrations/20261213235600_letter_import_runs/migration.sql', import.meta.url), 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('DELETE FROM letter_imports'));
    expect(cleanup).toHaveLength(1);
    const matched = await rows("SELECT provider_ref FROM letter_imports WHERE simulated AND status = 'MATCHED'");
    expect(matched.length).toBeGreaterThan(0);
    await rows(cleanup[0]!);
    expect(await imported('sim_left')).toEqual([]);
    expect(await rows('SELECT provider_ref FROM letter_imports WHERE simulated')).toEqual(matched);
  });
});

describe('the import finds more of the cases (14/12/2026)', () => {
  const live = (ref: string, to: Record<string, string>): Raw => ({
    _id: ref,
    mode: 'live',
    postage_type: 'ecopli',
    created_at: ago(15).toISOString(),
    to,
    events: [{ name: 'letter.sent', created_at: ago(15).toISOString() }],
  });
  const runOf = async () => letterImports.parse((await call('manager', 'GET', '/letters/imports')).body).run;
  let roux = '';
  let durand = '';
  let foch = '';

  beforeAll(async () => {
    await worker.stop();
    worker = startMailWorker(test, { letters, proofs, realLetters: true });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    roux = await made('Roux Frères', '13001');
    durand = await made('Pauline Durand', '44000', null, 'INDIVIDUAL');
    foch = await made('Garage Martin', '67000', null, 'COMPANY', '5 Avenue Foch');
    await made('Garage Martin', '67000');
    await made('Atelier Bon', '31000', null, 'COMPANY', '9 rue Alsace');
    await made('Atelier Bon', '31000', null, 'COMPANY', '9 rue Alsace');
    account = [
      // The company of the address, « Ets » left out.
      live('ltr_company', { name: 'M. Jean Martin', company: 'Ets Roux Frères', address_line1: '4 rue du Port', address_postalcode: '13001' }),
      // The words of the name in another order.
      live('ltr_order', { name: 'Mme DURAND Pauline', address_line1: '7 allée des Pins', address_postalcode: '44 000' }),
      // Two cases of that name: the one at the same street.
      live('ltr_street', { name: 'GARAGE MARTIN', address_line1: '5, avenue Foch', address_postalcode: '67000' }),
      // Two cases of that name at the same street: a person chooses.
      live('ltr_twins', { name: 'Mme Claire Bon', company: 'Atelier Bon', address_line1: '9 rue Alsace', address_postalcode: '31000' }),
      // No case yet.
      live('ltr_later', { name: 'Boulangerie Petit', address_line1: '1 place du Marché', address_postalcode: '59000' }),
    ];
  });

  it('matches by the company of the address, the words in any order, and the street between two cases of that name', async () => {
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_company')).toMatchObject([{ status: 'MATCHED', case_id: roux, automatic: true }]);
    expect(await imported('ltr_order')).toMatchObject([{ status: 'MATCHED', case_id: durand, automatic: true }]);
    expect(await imported('ltr_street')).toMatchObject([{ status: 'MATCHED', case_id: foch, automatic: true }]);
    expect(await imported('ltr_twins')).toMatchObject([{ status: 'PENDING', case_id: null }]);
    expect(await imported('ltr_later')).toMatchObject([{ status: 'PENDING' }]);
    expect(await runOf()).toMatchObject({ state: 'DONE', read: 5, added: 5, matched: 3, earlier: 0 });
    // The company is kept beside the name, and shown to whoever matches it.
    const list = letterImports.parse((await call('manager', 'GET', '/letters/imports')).body);
    expect(list.items.find((item) => item.recipient === 'Mme Claire Bon')).toMatchObject({ company: 'Atelier Bon', postalCode: '31000' });
    expect(await historyOf(roux, 'LETTER_IMPORTED')).toEqual([
      { title: 'Courrier importé de MySendingBox', detail: expect.stringMatching(/^Courrier simple · envoyé le .* · rattaché automatiquement$/u) },
    ]);
  });

  it('tries again the letters still waiting: one whose case came since joins it, an ignored one stays so', async () => {
    const [twins] = await imported('ltr_twins');
    expect((await call('manager', 'PUT', `/letters/imports/${twins!.id}`, { ignored: true })).status).toBe(204);
    const petit = await made('Boulangerie Petit', '59000');
    await made('Atelier Bon', '31000', null, 'COMPANY', '10 rue Alsace');
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_later')).toMatchObject([{ status: 'MATCHED', case_id: petit, automatic: true }]);
    expect(await imported('ltr_twins')).toMatchObject([{ status: 'IGNORED' }]);
    expect(await runOf()).toMatchObject({ state: 'DONE', added: 0, matched: 0, earlier: 1 });
    // Counts only in the journal.
    for (const entry of test.logs) expect(entry).not.toMatch(/Petit|Roux|Durand|Foch/u);
  });

  it('never matches on a case its author does not act on: the Director imports, the case of someone else waits', async () => {
    const other = await made('Fromagerie Blanc', '21000', test.s.manager);
    account = [live('ltr_director', { name: 'Fromagerie Blanc', address_postalcode: '21000' })];
    expect((await call('director', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_director')).toMatchObject([{ status: 'PENDING', case_id: null }]);
    // Asked again by the manager, who acts on it: it joins its case.
    expect((await call('manager', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_director')).toMatchObject([{ status: 'MATCHED', case_id: other, automatic: true }]);
  });
});

describe('each letter joins its debtor wherever it can be told apart (14/12/2026)', () => {
  const live = (ref: string, to: Record<string, string>, sentDaysAgo = 15): Raw => ({
    _id: ref,
    mode: 'live',
    postage_type: 'ecopli',
    created_at: ago(sentDaysAgo).toISOString(),
    to,
    events: [{ name: 'letter.sent', created_at: ago(sentDaysAgo).toISOString() }],
  });
  /** Another case of the debtor of `first`, for `creditor` (one open case per creditor and debtor), opened and closed on those days. */
  const another = async (first: string, opened: Date, closed: Date | null, creditor = test.s.creditorA) => {
    reference += 1;
    const [found] = await rows<{ id: string }>(
      `INSERT INTO cases (reference, creditor_id, debtor_id, officer_id, status, debtor_address, debtor_postal_code, debtor_city, opened_on, closed_on)
       SELECT $1, $5::uuid, debtor_id, officer_id, 'REMINDER', debtor_address, debtor_postal_code, debtor_city, $2::date, $3::date FROM cases WHERE id = $4
       RETURNING id`,
      [`LGR-2026-${reference}`, dayOf(opened), closed ? dayOf(closed) : null, first, creditor],
    );
    return found!.id;
  };
  let moved = '';
  let person = '';
  let office = '';
  let then = '';

  // Held and imported by the Director: the manager has asked its ten imports of the hour in this file.
  beforeAll(async () => {
    await worker.stop();
    worker = startMailWorker(test, { letters, proofs, realLetters: true });
    await storeKey('MYSENDINGBOX_API_KEY', 'live_abcdefghij');
    moved = await made('Menuiserie Arnaud', '33000', test.s.director);
    person = await made('Louis Garnier', '35000', test.s.director, 'INDIVIDUAL');
    await made('Hélène Moreau', '06000', test.s.director, 'INDIVIDUAL');
    office = await made('Imprimerie Lenoir', '76000', test.s.director, 'COMPANY', '3 rue Jeanne d’Arc');
    await rows('UPDATE cases SET opened_on = $1::date WHERE id = $2', [dayOf(ago(200)), office]);
    const old = await made('Transports Vidal', '87000', test.s.director);
    await rows("UPDATE cases SET opened_on = $1::date, closed_on = $2::date, status = 'SETTLED' WHERE id = $3", [dayOf(ago(300)), dayOf(ago(100)), old]);
    then = await another(old, ago(90), null);
    await another(old, ago(5), null, test.s.creditorB);
    account = [
      // A company that moved: the name, another postal code.
      live('ltr_moved', { name: 'Menuiserie Arnaud SARL', address_line1: '2 quai Sainte-Croix', address_postalcode: '33800', address_city: 'Bordeaux' }),
      // A person in the same city, another postal code.
      live('ltr_city', { name: 'M. Louis Garnier', address_line1: '6 rue de Brest', address_postalcode: '35200', address_city: 'Ville' }),
      // A person of that name in another city: a person chooses.
      live('ltr_elsewhere', { name: 'Mme Hélène Moreau', address_line1: '1 rue Haute', address_postalcode: '13100', address_city: 'Aix' }),
      // Not the name of the debtor, but their street and postal code.
      live('ltr_office', { name: 'Service comptabilité', address_line1: '3, rue Jeanne d’Arc', address_postalcode: '76000' }),
      // Three cases of one debtor: the one open on the day the letter left.
      live('ltr_then', { name: 'Transports Vidal', address_line1: '1 rue de la Paix', address_postalcode: '87000' }, 30),
    ];
  });

  it('joins a company that moved, a person in the same city, the debtor at the street, and the case open on that day', async () => {
    expect((await call('director', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_moved')).toMatchObject([{ status: 'MATCHED', case_id: moved, automatic: true }]);
    expect(await imported('ltr_city')).toMatchObject([{ status: 'MATCHED', case_id: person, automatic: true }]);
    expect(await imported('ltr_elsewhere')).toMatchObject([{ status: 'PENDING', case_id: null }]);
    expect(await imported('ltr_office')).toMatchObject([{ status: 'MATCHED', case_id: office, automatic: true }]);
    expect(await imported('ltr_then')).toMatchObject([{ status: 'MATCHED', case_id: then, automatic: true }]);
  });

  it('never lets a street decide when the name is that of another debtor', async () => {
    await made('Garage Lefort', '80000', test.s.director, 'COMPANY', '4 rue Gambetta');
    await made('Garage Lefort', '80000', test.s.director, 'COMPANY', '4 rue Gambetta');
    await made('Boucherie Roy', '80000', test.s.director, 'COMPANY', '8 rue Gambetta');
    account = [live('ltr_named', { name: 'Garage Lefort', address_line1: '8 rue Gambetta', address_postalcode: '80000' })];
    expect((await call('director', 'POST', '/letters/imports', { since: SINCE })).status).toBe(204);
    await worker.run();
    expect(await imported('ltr_named')).toMatchObject([{ status: 'PENDING', case_id: null }]);
  });
});
