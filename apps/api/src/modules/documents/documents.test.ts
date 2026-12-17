import { documentCases, documentHistory, documentList, documentTrash, importedDocument } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { deflateRawSync, deflateSync } from 'node:zlib';
import { databaseCode } from '../../platform/database/codes';
import { Database, type Transaction } from '../../platform/database/database';
import { TryLater } from '../../platform/queue/errors';
import { SimulatedScanner } from '../../platform/scanner/scanner';
import { storageFor, type Storage } from '../../platform/storage/storage';
import { documentJobs } from './documents.jobs';
import { checkFile } from './file-type';

let test: TestApp;
let worker: MailWorker;
let creditor: string;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const text = (value: string) => new TextEncoder().encode(value);
const PDF = (extra = '') => text(`%PDF-1.4\n1 0 obj << /Type /Catalog ${extra}>> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n`);
const EICAR = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*';
/** As the portal sends it: the file alone, without its name. */
const send = (as: string, file: Uint8Array, type = 'application/pdf') =>
  test.call('POST', '/staff/documents/import', { as, file, headers: { 'content-type': type, 'idempotency-key': randomUUID() } });
const imported = async (as: string, file: Uint8Array) => {
  const answer = await send(as, file);
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return importedDocument.parse(answer.body);
};
/** « Tous les documents », as the screen asks for it: the filters in the URL, the search in the body. */
const search = async (as: string, query = '', filters = '') => {
  const answer = await test.call('POST', `/staff/documents/search${filters ? `?${filters}` : ''}`, { as, body: { query } });
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  return documentList.parse(answer.body);
};
const list = (as: string) => search(as, '', 'size=100');
const share = (as: string, id: string) => test.call('POST', `/staff/documents/${id}/share`, { as, headers: { 'idempotency-key': randomUUID() } });
let reference = 80_000;
const makeCase = async (officer: string | null, invoice: string) => {
  const [debtor] = await rows<{ id: string }>("INSERT INTO debtors (kind, name) VALUES ('INDIVIDUAL', 'Paul Meunier') RETURNING id");
  reference += 1;
  const [made] = await rows<{ id: string }>('INSERT INTO cases (reference, creditor_id, debtor_id, officer_id) VALUES ($1, $2, $3, $4) RETURNING id', [
    `LGR-2026-${reference}`,
    creditor,
    debtor!.id,
    officer,
  ]);
  await rows(
    "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, $3, '2026-09-01', '2026-10-01', 1000, 1000)",
    [made!.id, creditor, invoice],
  );
  return made!.id;
};

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test);
  creditor = (await rows<{ id: string }>("INSERT INTO creditors (name) VALUES ('Crédit Horizon') RETURNING id"))[0]!.id;
});
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('a file received', () => {
  it('goes with the case whose invoice number it carries, among those one acts on', async () => {
    const id = await makeCase(test.s.officerA, 'CH-2026-0871');
    const { id: document, status } = await imported('officerA', PDF('/Title (Facture CH-2026-0871 relance) '));
    expect(status).toBe('ATTACHED');
    const [invoice] = await rows<{ id: string }>('SELECT id FROM case_invoices WHERE case_id = $1', [id]);
    expect(await rows('SELECT case_id, invoice_id, category, title, scan_status FROM documents WHERE id = $1', [document])).toEqual([
      { case_id: id, invoice_id: invoice!.id, category: 'INVOICE', title: 'Document importé', scan_status: 'PENDING' },
    ]);
    // A file that names two invoices of the case goes with it, the copy of neither (question 271).
    await rows(
      "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'CH-2026-0872', '2026-09-01', '2026-10-01', 1000, 1000)",
      [id, creditor],
    );
    const both = await imported('officerA', PDF('(CH-2026-0871 et CH-2026-0872) '));
    expect(both.status).toBe('ATTACHED');
    expect(await rows('SELECT case_id, invoice_id FROM documents WHERE id = $1', [both.id])).toEqual([{ case_id: id, invoice_id: null }]);
    // Someone else's case is never chosen.
    expect((await imported('officerB', PDF('(CH-2026-0871) '))).status).toBe('TO_FILE');
  });

  it('is to be filed otherwise, seen by its sender and the manager only', async () => {
    const { id, status } = await imported('officerA', PDF());
    expect(status).toBe('TO_FILE');
    expect((await rows<{ original_name: string }>('SELECT original_name FROM documents WHERE id = $1', [id]))[0]!.original_name).toMatch(
      /^Document importé le \d{2}\/\d{2}\/\d{4}\.pdf$/u,
    );
    expect((await list('officerA')).items.some((item) => item.id === id)).toBe(true);
    expect((await list('manager')).items.find((item) => item.id === id)).toMatchObject({ status: 'Analyse en cours', caseId: null });
    expect((await list('officerB')).items.some((item) => item.id === id)).toBe(false);
    expect((await list('director')).items.some((item) => item.id === id)).toBe(false);
  });

  it('is refused when its real type is not the one announced, or when a PDF carries code', async () => {
    for (const [file, type] of [
      [text('MZ\u0090\u0000 programme'), 'application/pdf'],
      [PDF(), 'image/png'],
      [PDF('/OpenAction << /S /JavaScript /JS (app.alert(1)) >> '), 'application/pdf'],
      [PDF('/J#61vaScript (x) '), 'application/pdf'],
      [text('texte'), 'text/plain'],
    ] as const) {
      expect((await send('officerA', file, type)).status).toBe(415);
    }
    expect((await send('officerA', new Uint8Array(0))).status).toBe(422);
    expect(
      (await test.call('POST', '/staff/documents/import', { as: 'officerA', body: { file: 'x' }, headers: { 'idempotency-key': randomUUID() } })).status,
    ).toBe(422);
    expect(checkFile(PDF('/URI (https://exemple.test) '), 'application/pdf')).toBe('PDF');
  });

  it('is read only once ClamAV found it clean, under a neutral name; infected, the file is erased', async () => {
    await makeCase(test.s.officerA, 'CH-2026-0999');
    const clean = await imported('officerA', PDF('(CH-2026-0999) '));
    const sick = await imported('officerA', text(`%PDF-1.4\n(CH-2026-0999)\n${EICAR}\n%%EOF`));
    expect((await test.call('GET', `/staff/documents/${clean.id}/file`, { as: 'officerA' })).status).toBe(409);
    await worker.run();
    const file = await test.call('GET', `/staff/documents/${clean.id}/file`, { as: 'officerA' });
    expect(file.status).toBe(200);
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="document.pdf"');
    expect(new TextDecoder().decode(file.body as Uint8Array)).toContain('%PDF-1.4');
    expect(await rows('SELECT scan_status FROM documents WHERE id = $1', [sick.id])).toEqual([{ scan_status: 'INFECTED' }]);
    expect((await test.call('GET', `/staff/documents/${sick.id}/file`, { as: 'officerA' })).status).toBe(409);
    expect((await test.call('GET', `/staff/documents/${clean.id}/file`, { as: 'officerB' })).status).toBe(404);
    expect((await list('officerA')).items.find((item) => item.id === sick.id)?.status).toBe('Bloqué par l’antivirus');
  });

  it('found infected is erased for sure: a storage that fails is asked again by the same task, and says what it is', async () => {
    await makeCase(test.s.officerA, 'CH-2026-0998');
    const sick = await imported('officerA', text(`%PDF-1.4\n(CH-2026-0998)\n${EICAR}\n%%EOF`));
    const [{ key }] = (await rows<{ key: string }>('SELECT storage_key AS key FROM documents WHERE id = $1', [sick.id])) as [{ key: string }];
    const real = storageFor(test.config);
    const asked: string[] = [];
    let down: 'read' | 'erase' | null = 'read';
    const failing = {
      read: (wanted: string) => (asked.push('read'), down === 'read' ? Promise.reject(new Error('bucket')) : real.read(wanted)),
      erase: (wanted: string) => (asked.push('erase'), down === 'erase' ? Promise.reject(new Error('bucket')) : real.erase(wanted)),
      serverOnly: () => real.serverOnly(),
    } as unknown as Storage;
    const jobs = new Database(test.database.url('jobs'));
    const run = () =>
      documentJobs(failing, new SimulatedScanner())['scan-document']!.run({
        taskId: randomUUID(),
        payload: { document: sick.id },
        asAuthor: () => Promise.reject(new Error('not used')),
        authorize: () => Promise.resolve((work) => jobs.run({ kind: 'worker', job: 'documents' }, work)),
      });
    const status = async () => (await rows<{ scan_status: string }>('SELECT scan_status FROM documents WHERE id = $1', [sick.id]))[0]!.scan_status;
    try {
      // The file cannot be read: it is not the antivirus that fails.
      const unread = await run().catch((thrown: unknown) => thrown);
      expect(unread).toBeInstanceOf(TryLater);
      expect(unread).toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
      expect(await status()).toBe('PENDING');
      // Read and found infected, but the erasure fails: the task is not over.
      down = 'erase';
      await expect(run()).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
      expect(await status()).toBe('INFECTED');
      expect((await real.read(key)).byteLength).toBeGreaterThan(0);
      // Run again: no second reading, the erasure alone, until it is done.
      asked.length = 0;
      await expect(run()).rejects.toMatchObject({ code: 'STORAGE_UNAVAILABLE' });
      down = null;
      await run();
      expect(asked).toEqual(['erase', 'erase']);
      await expect(real.read(key)).rejects.toThrow('file not found');
      // And once more, for nothing.
      await run();
      expect(await status()).toBe('INFECTED');
    } finally {
      await jobs.close();
    }
  });
});

describe('sharing with the creditor', () => {
  it('only a clean document of a case one acts on, without the access code', async () => {
    await makeCase(test.s.officerA, 'CH-2026-1234');
    const { id } = await imported('officerA', PDF('(CH-2026-1234) '));
    expect((await share('officerA', id)).status).toBe(409);
    await worker.run();
    expect((await share('director', id)).status).toBe(403);
    expect((await share('officerB', id)).status).toBe(404);
    expect((await share('officerA', id)).status).toBe(204);
    expect((await list('officerA')).items.find((item) => item.id === id)?.status).toBe('Partagé au créancier');
    await rows('UPDATE documents SET shared_with_creditor_at = NULL WHERE id = $1', [id]);
    await expect(rows('UPDATE documents SET contains_access_code = true, shared_with_creditor_at = now() WHERE id = $1', [id])).rejects.toThrow(
      /documents_shared/u,
    );
    await rows('UPDATE documents SET contains_access_code = true WHERE id = $1', [id]);
    expect(await share('officerA', id)).toMatchObject({ status: 409, body: { code: 'CONTAINS_ACCESS_CODE' } });
    const unfiled = await imported('manager', PDF());
    expect(await share('manager', unfiled.id)).toMatchObject({ status: 409, body: { code: 'TO_FILE' } });
  });
});

describe('what a file may not hide', () => {
  const compressed = (inside: string) => {
    const stream = deflateSync(Buffer.from(inside, 'latin1'));
    return new Uint8Array([
      ...text('%PDF-1.7\n2 0 obj << /Type /ObjStm /N 1 /First 4 /Filter /FlateDecode /Length ' + stream.length + ' >>\nstream\n'),
      ...stream,
      ...text('\nendstream\nendobj\n%%EOF\n'),
    ]);
  };
  /** A zip of one Word document, with the entries asked for. */
  const docx = (entries: Record<string, string>) => {
    const parts: Buffer[] = [];
    for (const [name, content] of Object.entries({ '[Content_Types].xml': '<Types/>', 'word/document.xml': '<w:document/>', ...entries })) {
      const data = deflateRawSync(Buffer.from(content));
      const head = Buffer.alloc(30);
      head.writeUInt32LE(0x04034b50, 0);
      head.writeUInt16LE(8, 8);
      head.writeUInt32LE(data.length, 18);
      head.writeUInt32LE(content.length, 22);
      head.writeUInt16LE(Buffer.byteLength(name), 26);
      parts.push(head, Buffer.from(name), data);
    }
    return new Uint8Array(Buffer.concat(parts));
  };
  const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

  it('opens the compressed objects of a PDF to look for code', () => {
    expect(checkFile(compressed('1 0 << /Type /Page >>'), 'application/pdf')).toBe('PDF');
    expect(checkFile(compressed('1 0 << /OpenAction << /S /JavaScript /JS (app.alert(1)) >> >>'), 'application/pdf')).toBeNull();
    expect(checkFile(compressed('1 0 << /AA << /O 3 0 R >> >>'), 'application/pdf')).toBeNull();
    // Objects that cannot be opened are not taken on trust.
    expect(checkFile(text('%PDF-1.7\n2 0 obj << /Type /ObjStm /Filter /FlateDecode >>\nstream\nnot zlib\nendstream\n%%EOF'), 'application/pdf')).toBeNull();
  });

  it('refuses a Word document with an embedded object, a macro or a link to the outside', () => {
    expect(checkFile(docx({}), WORD)).toBe('DOCX');
    expect(checkFile(docx({ 'word/embeddings/oleObject1.bin': 'x' }), WORD)).toBeNull();
    expect(checkFile(docx({ 'word/vbaProject.bin': 'x' }), WORD)).toBeNull();
    expect(checkFile(docx({ 'word/_rels/settings.xml.rels': '<Relationship Target="https://exemple.test/t.dotm" TargetMode="External"/>' }), WORD)).toBeNull();
  });

  it('never attaches a document by a number too short to tell', async () => {
    await makeCase(test.s.officerA, 'F-12');
    expect((await imported('officerA', PDF('(F-12) '))).status).toBe('TO_FILE');
  });

  it('is shared by PostgreSQL only: the team cannot write the share by hand', async () => {
    await makeCase(test.s.officerA, 'CH-2026-7777');
    const { id } = await imported('officerA', PDF('(CH-2026-7777) '));
    await worker.run();
    const officer = { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    await expect(
      test.app.get(Database).run(officer, (tx) => tx.$executeRaw`UPDATE documents SET shared_with_creditor_at = now() WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/permission denied/u);
    expect((await share('officerA', id)).status).toBe(204);
    expect(await rows("SELECT action FROM audit_log WHERE action = 'DOCUMENT_SHARED' AND entity_id = $1", [id])).toHaveLength(1);
  });

  it('notes a download by the Director outside of their cases', async () => {
    await makeCase(test.s.officerA, 'CH-2026-8888');
    const { id } = await imported('officerA', PDF('(CH-2026-8888) '));
    await worker.run();
    expect((await test.call('GET', `/staff/documents/${id}/file`, { as: 'director' })).status).toBe(200);
    expect((await test.call('GET', `/staff/documents/${id}/file`, { as: 'officerA' })).status).toBe(200);
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'DOCUMENT_DOWNLOADED' AND entity_id = $1", [id])).toEqual([{ actor_id: test.s.director }]);
  });
});

describe('the history of a document', () => {
  const history = async (as: string, id: string) => {
    const answer = await test.call('GET', `/staff/documents/${id}/history`, { as });
    return answer.status === 200 ? documentHistory.parse(answer.body).items.map((item) => [item.title, item.who]) : answer.status;
  };

  it('tells its arrival, its analysis and its sharing, and the downloads of the audit to the Director alone', async () => {
    await makeCase(test.s.officerA, 'CH-2026-6543');
    const { id } = await imported('officerA', PDF('(CH-2026-6543) '));
    const [me] = await rows<{ name: string }>("SELECT first_name || ' ' || last_name AS name FROM users WHERE id = $1", [test.s.officerA]);
    expect(await history('officerA', id)).toEqual([['Document importé', me!.name]]);
    await worker.run();
    expect((await share('officerA', id)).status).toBe(204);
    expect((await test.call('GET', `/staff/documents/${id}/file`, { as: 'director' })).status).toBe(200);
    const told = [
      ['Document importé', me!.name],
      ['Analysé : aucune menace', null],
      ['Partagé au créancier', me!.name],
    ];
    expect(await history('officerA', id)).toEqual(told);
    expect(await history('manager', id)).toEqual(told);
    // The audit is read by the Director alone (and the Developer, who reads no document).
    expect(await history('director', id)).toEqual([...told, ['Téléchargé hors de ses dossiers', expect.any(String)]]);
    // A document of a case one does not read is not there; the Developer without the delegation reads none.
    expect(await history('officerB', id)).toBe(404);
    expect(await history('developerAlone', id)).toBe(403);
    expect(await history('officerA', randomUUID())).toBe(404);
  });
});

describe('the list of documents (06/12/2026)', () => {
  /** A document as the API keeps it, of a case or to be filed. */
  const file = async (
    caseId: string | null,
    name: string,
    { category = 'EVIDENCE', scan = 'CLEAN', shared = false, at = new Date() }: { category?: string; scan?: string; shared?: boolean; at?: Date } = {},
  ) =>
    (
      await rows<{ id: string }>(
        `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, author_id, scan_status, scanned_at, shared_with_creditor_at, created_at)
         VALUES ($1, $2, $3, 'PDF', 'Pièce', $4, gen_random_uuid()::text, 2048, repeat('0', 64), 'UPLOAD', $5, $6, $7, $8, $9) RETURNING id`,
        [caseId, caseId ? creditor : null, category, name, test.s.officerA, scan, scan === 'PENDING' ? null : new Date(), shared ? new Date() : null, at],
      )
    )[0]!.id;
  const names = (list: { items: { name: string }[] }) => list.items.map((item) => item.name);

  it('pages, sorts and counts on the API, among every document one may read', async () => {
    const id = await makeCase(test.s.officerA, 'LS-2026-0001');
    for (let n = 1; n <= 30; n += 1)
      await file(id, `Pièce ${String(n).padStart(2, '0')}.pdf`, { category: n <= 10 ? 'INVOICE' : 'EVIDENCE', at: new Date(Date.UTC(2026, 0, n, 12)) });
    const first = await search('officerA', 'LS-2026-0001');
    expect(first).toMatchObject({ found: 30, page: 1, counts: { INVOICE: 10, EVIDENCE: 20, COURT: 0 } });
    expect(first.items).toHaveLength(25);
    expect(first.items[0]?.name).toBe('Pièce 30.pdf');
    // A page beyond the last gives the last one.
    const last = await search('officerA', 'LS-2026-0001', 'page=9');
    expect(last.page).toBe(2);
    expect(names(last)).toEqual(['Pièce 05.pdf', 'Pièce 04.pdf', 'Pièce 03.pdf', 'Pièce 02.pdf', 'Pièce 01.pdf']);
    expect(names(await search('officerA', 'LS-2026-0001', 'sort=name&size=50')).slice(0, 2)).toEqual(['Pièce 01.pdf', 'Pièce 02.pdf']);
    // A category keeps the counts of the others, which follow the search.
    expect(await search('officerA', 'LS-2026-0001', 'category=INVOICE')).toMatchObject({ found: 10, counts: { INVOICE: 10, EVIDENCE: 20 } });
    // Someone who does not read the case finds nothing of it; a filter outside the contract is refused.
    expect((await search('officerB', 'LS-2026-0001')).found).toBe(0);
    for (const filters of ['size=30', 'page=0', 'category=OTHER', 'state=LOST', 'sort=size'])
      expect((await test.call('POST', `/staff/documents/search?${filters}`, { as: 'officerA', body: { query: '' } })).status).toBe(422);
  });

  it('finds a document by its name, the number of an invoice or the reference of its case, without accents or capitals', async () => {
    const id = await makeCase(test.s.officerA, 'NUM-2026-4242');
    const [made] = await rows<{ reference: string }>('SELECT reference FROM cases WHERE id = $1', [id]);
    const named = await file(id, 'Procès-verbal de livraison.pdf');
    const found = async (query: string) => (await search('officerA', query, 'size=100')).items.map((item) => item.id);
    expect(await found('proces-VERBAL de livraison')).toContain(named);
    expect(await found('num-2026-4242')).toEqual([named]);
    expect(await found(made!.reference)).toEqual([named]);
    expect(await found('aucun document de ce nom')).toEqual([]);
  });

  it('filters by « Statut » and says the last sending in « Suivi »', async () => {
    const id = await makeCase(test.s.officerA, 'ST-2026-0001');
    const scanning = await file(id, 'En analyse.pdf', { scan: 'PENDING' });
    const blocked = await file(id, 'Refusé.pdf', { scan: 'INFECTED' });
    const shared = await file(id, 'Partagé.pdf', { shared: true });
    const kept = await file(id, 'Gardé.pdf');
    const ids = async (state: string) => (await search('officerA', 'ST-2026-0001', `state=${state}`)).items.map((item) => item.id);
    expect(await ids('SCANNING')).toEqual([scanning]);
    expect(await ids('BLOCKED')).toEqual([blocked]);
    expect(await ids('SHARED')).toEqual([shared]);
    expect(await ids('RECEIVED')).toEqual([kept]);
    const item = async (document: string) => (await search('officerA', 'ST-2026-0001')).items.find((entry) => entry.id === document);
    expect(await item(shared)).toMatchObject({ state: 'SHARED', status: 'Partagé au créancier', tone: 'marine', tracking: '—' });
    const [sending] = await rows<{ id: string }>(
      `INSERT INTO sendings (case_id, creditor_id, channel, template, document_id, created_by) VALUES ($1, $2, 'REGISTERED_LETTER', 'FRIENDLY', $3, $4) RETURNING id`,
      [id, creditor, kept, test.s.officerA],
    );
    expect((await item(kept))?.tracking).toMatch(/^Lettre recommandée · envoi demandé le \d{2}\/\d{2}\/\d{4}$/u);
    // As the worker writes it: uncertain while the provider answers, then sent.
    await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [sending!.id]);
    expect((await item(kept))?.tracking).toMatch(/^Lettre recommandée · envoi à vérifier, demandé le \d{2}\/\d{2}\/\d{4}$/u);
    await rows("UPDATE sendings SET status = 'SENT', sent_at = '2026-11-18T10:00:00Z' WHERE id = $1", [sending!.id]);
    expect((await item(kept))?.tracking).toBe('Lettre recommandée · envoyée le 18/11/2026');
    // Then as MySendingBox and La Poste say it (06/12/2026): the number of the letter, a notice left, the delivery.
    await rows(
      "UPDATE sendings SET confirmed_at = '2026-11-19T08:00:00Z', tracking_number = '1A01234567890', presented_at = '2026-11-20T09:00:00Z' WHERE id = $1",
      [sending!.id],
    );
    expect((await item(kept))?.tracking).toBe('Lettre recommandée n° 1A01234567890 · avisée le 20/11/2026, en instance au bureau de poste');
    await rows("UPDATE sendings SET delivered_at = '2026-11-23T09:00:00Z' WHERE id = $1", [sending!.id]);
    expect((await item(kept))?.tracking).toBe('Lettre recommandée n° 1A01234567890 · distribuée le 23/11/2026');
    // A letter that came back says so, and why.
    const back = await file(id, 'Retour.pdf');
    const [returned] = await rows<{ id: string }>(
      `INSERT INTO sendings (case_id, creditor_id, channel, template, document_id, created_by) VALUES ($1, $2, 'REGISTERED_LETTER', 'FRIENDLY', $3, $4) RETURNING id`,
      [id, creditor, back, test.s.officerA],
    );
    await rows("UPDATE sendings SET status = 'UNCERTAIN' WHERE id = $1", [returned!.id]);
    await rows(
      `UPDATE sendings SET status = 'SENT', sent_at = '2026-11-18T10:00:00Z', confirmed_at = '2026-11-19T08:00:00Z',
         undelivered_at = '2026-12-04T09:00:00Z', undelivered_reason = 'RETURNED' WHERE id = $1`,
      [returned!.id],
    );
    expect((await item(back))?.tracking).toBe('Lettre recommandée · non distribuée le 04/12/2026 (retour à l’expéditeur)');
    // To be filed: seen by its author and the manager.
    const loose = await file(null, 'Sans dossier.pdf');
    for (const as of ['manager', 'officerA'])
      expect((await search(as, '', 'state=TO_FILE&size=100')).items.find((entry) => entry.id === loose)).toMatchObject({
        state: 'TO_FILE',
        status: 'À classer',
      });
    expect((await search('officerB', '', 'state=TO_FILE&size=100')).items.some((entry) => entry.id === loose)).toBe(false);
  });

  it('says what may be done with a document, and what the detail shows of it (11/12/2026)', async () => {
    const id = await makeCase(test.s.officerA, 'DE-2026-0001');
    await file(id, 'Pièce du détail.pdf', { shared: true });
    const seen = async (as: string) => (await search(as, 'Pièce du détail')).items[0];
    const day = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/u) as string;
    expect(await seen('officerA')).toMatchObject({ canAct: true, containsAccessCode: false, sharedOn: day, scannedOn: day, visibleToDebtor: false });
    // The Director only reads it: what the screen must not offer.
    expect(await seen('director')).toMatchObject({ canAct: false, sharedOn: day });
    await rows(
      `INSERT INTO documents (case_id, creditor_id, category, kind, title, original_name, storage_key, size_bytes, sha256, source, uploaded_by_creditor, scan_status)
       VALUES ($1, $2, 'EVIDENCE', 'PDF', 'Pièce', 'Pièce du créancier DE.pdf', gen_random_uuid()::text, 2048, repeat('0', 64), 'CREDITOR', $2, 'PENDING')`,
      [id, creditor],
    );
    expect((await search('officerA', 'Pièce du créancier DE')).items[0]).toMatchObject({ author: 'Créancier', sharedOn: null, scannedOn: null });
  });

  it('says whose opening of a file the audit notes, as a download, for its preview', async () => {
    const id = await makeCase(test.s.officerA, 'AU-2026-0001');
    const kept = await file(id, 'Pièce suivie.pdf');
    const audited = async (as: string) => (await search(as, 'AU-2026-0001')).items.map((item) => [item.id, item.auditedReading]);
    expect(await audited('officerA')).toEqual([[kept, false]]);
    expect(await audited('manager')).toEqual([[kept, false]]);
    // The Director reads every case and acts on his own: the file of another is noted when opened.
    expect(await audited('director')).toEqual([[kept, true]]);
    // To be filed, on no case: noted whoever opens it.
    const loose = await file(null, 'Pièce sans dossier AU.pdf');
    expect((await search('manager', 'Pièce sans dossier AU')).items).toMatchObject([{ id: loose, auditedReading: true }]);
  });
});

describe('« Rattacher à un dossier » (06/12/2026)', () => {
  const cases = async (as: string, id: string, query: string) => {
    const answer = await test.call('POST', `/staff/documents/${id}/cases`, { as, body: { query } });
    return answer.status === 200 ? documentCases.parse(answer.body).items.map((item) => item.id) : answer.status;
  };
  const attach = async (as: string, id: string, caseId: string) =>
    (await test.call('POST', `/staff/documents/${id}/attach`, { as, body: { caseId }, headers: { 'idempotency-key': randomUUID() } })).status;

  it('offers the open cases one acts on, then files the document there, with the histories of both and the audit', async () => {
    const theirs = await makeCase(test.s.officerA, 'RA-2026-0001');
    const others = await makeCase(test.s.officerB, 'RA-2026-0002');
    const closed = await makeCase(test.s.officerA, 'RA-2026-0003');
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [closed]);
    const { id, status } = await imported('officerA', PDF());
    expect(status).toBe('TO_FILE');
    // By the number of an invoice, among the open cases one acts on; nothing for a single character.
    expect(await cases('officerA', id, 'RA-2026')).toEqual([theirs]);
    expect(await cases('officerA', id, 'R')).toEqual([]);
    expect(new Set((await cases('manager', id, 'RA-2026')) as string[])).toEqual(new Set([theirs, others]));
    expect(documentCases.parse((await test.call('POST', `/staff/documents/${id}/cases`, { as: 'officerA', body: { query: 'RA-2026' } })).body).items).toEqual([
      { id: theirs, debtor: 'Paul Meunier', identifier: 'Particulier', creditor: 'Crédit Horizon', reference: expect.stringMatching(/^LGR-2026-/u) },
    ]);
    // A document to file is seen by its sender and the manager alone.
    expect(await cases('officerB', id, 'RA-2026')).toBe(404);
    expect(await attach('officerB', id, others)).toBe(404);
    // A case one does not read is not there; a closed one takes nothing more.
    expect(await attach('officerA', id, others)).toBe(404);
    expect(await attach('officerA', id, closed)).toBe(409);
    expect(await attach('officerA', id, theirs)).toBe(204);
    const [filed] = await rows<{ case_id: string; creditor_id: string; filed_by: string; filed_at: Date | null }>(
      'SELECT case_id, creditor_id, filed_by, filed_at FROM documents WHERE id = $1',
      [id],
    );
    expect(filed).toMatchObject({ case_id: theirs, creditor_id: creditor, filed_by: test.s.officerA });
    expect(filed!.filed_at).not.toBeNull();
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_FILED'", [theirs])).toEqual([
      { title: 'Document rattaché au dossier', detail: expect.stringMatching(/^Document importé le /u) },
    ]);
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'DOCUMENT_FILED' AND entity_id = $1", [id])).toEqual([{ actor_id: test.s.officerA }]);
    // Filed once: neither offered a case nor filed again.
    expect(await attach('officerA', id, theirs)).toBe(409);
    expect(await cases('officerA', id, 'RA-2026')).toBe(409);
    const [me] = await rows<{ name: string }>("SELECT first_name || ' ' || last_name AS name FROM users WHERE id = $1", [test.s.officerA]);
    const told = documentHistory.parse((await test.call('GET', `/staff/documents/${id}/history`, { as: 'officerA' })).body).items;
    expect(told.map((item) => [item.title, item.who])).toContainEqual(['Rattaché au dossier', me!.name]);
    expect((await search('officerA', 'RA-2026-0001')).items.find((item) => item.id === id)).toMatchObject({ caseId: theirs });
  });

  it('refuses a case one only reads, and a file blocked by the antivirus', async () => {
    const officers = await makeCase(test.s.officerA, 'RB-2026-0001');
    // The Director reads every case and acts on their own alone.
    const { id } = await imported('director', PDF());
    expect(await cases('director', id, 'RB-2026')).toEqual([]);
    expect(await attach('director', id, officers)).toBe(403);
    const [blocked] = await rows<{ id: string }>(
      `INSERT INTO documents (category, kind, title, original_name, storage_key, size_bytes, sha256, source, author_id, scan_status, scanned_at)
       VALUES ('EVIDENCE', 'PDF', 'Document importé', 'document.pdf', gen_random_uuid()::text, 10, repeat('0', 64), 'UPLOAD', $1, 'INFECTED', now()) RETURNING id`,
      [test.s.officerA],
    );
    expect(await cases('officerA', blocked!.id, 'RB-2026')).toBe(409);
    expect(await attach('officerA', blocked!.id, officers)).toBe(409);
    expect(await rows('SELECT case_id FROM documents WHERE id = ANY ($1::uuid[])', [[id, blocked!.id]])).toEqual([{ case_id: null }, { case_id: null }]);
  });

  it('is done by PostgreSQL alone, which checks the document and the case again', async () => {
    const theirs = await makeCase(test.s.officerA, 'RC-2026-0001');
    const others = await makeCase(test.s.officerB, 'RC-2026-0002');
    const { id } = await imported('officerA', PDF());
    const database = test.app.get(Database);
    const officerA = { kind: 'staff', userId: test.s.officerA, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    const officerB = { kind: 'staff', userId: test.s.officerB, role: 'CLAIMS_OFFICER', delegations: [] } as const;
    await expect(
      database.run(officerA, (tx) => tx.$executeRaw`UPDATE documents SET case_id = ${theirs}::uuid, creditor_id = ${creditor}::uuid WHERE id = ${id}::uuid`),
    ).rejects.toThrow(/permission denied/u);
    // Another's document to file, or a case one does not act on: refused inside.
    await expect(database.run(officerB, (tx) => tx.$executeRaw`SELECT app.file_document(${id}::uuid, ${others}::uuid)`)).rejects.toThrow(/LG409|refused/u);
    await expect(database.run(officerA, (tx) => tx.$executeRaw`SELECT app.file_document(${id}::uuid, ${others}::uuid)`)).rejects.toThrow(/LG409|refused/u);
    expect(await rows('SELECT case_id FROM documents WHERE id = $1', [id])).toEqual([{ case_id: null }]);
  });
});

describe('a file dropped in « Documents » of a case (13/12/2026)', () => {
  /** As the tab of the case sends it: the file alone, the case in the URL. */
  const drop = (as: string, caseId: string, file: Uint8Array, type = 'application/pdf') =>
    test.call('POST', `/staff/documents/import?caseId=${caseId}`, { as, file, headers: { 'content-type': type, 'idempotency-key': randomUUID() } });
  const dropped = async (as: string, caseId: string, file: Uint8Array, type?: string) => {
    const answer = await drop(as, caseId, file, type);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return importedDocument.parse(answer.body);
  };
  const filed = async (id: string) => (await rows('SELECT case_id, invoice_id, category FROM documents WHERE id = $1', [id]))[0];
  const count = async () => (await rows<{ count: number }>('SELECT count(*)::int AS count FROM documents'))[0]!.count;
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);

  it('goes to that case alone, even when its text names the invoice of another one', async () => {
    const theirs = await makeCase(test.s.officerA, 'DD-2026-0001');
    const other = await makeCase(test.s.officerA, 'DD-2026-0002');
    // Without the case, its number would have sent it to the other one.
    const { id, status } = await dropped('officerA', theirs, PDF('(Facture DD-2026-0002) '));
    expect(status).toBe('ATTACHED');
    expect(await rows('SELECT case_id, creditor_id, invoice_id, category, source, author_id, scan_status FROM documents WHERE id = $1', [id])).toEqual([
      { case_id: theirs, creditor_id: creditor, invoice_id: null, category: 'EVIDENCE', source: 'UPLOAD', author_id: test.s.officerA, scan_status: 'PENDING' },
    ]);
    expect(await rows("SELECT title, detail FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_ADDED'", [theirs])).toEqual([
      { title: 'Document ajouté', detail: expect.stringMatching(/^Document importé le \d{2}\/\d{2}\/\d{4}\.pdf$/u) },
    ]);
    expect(await rows("SELECT id FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_ADDED'", [other])).toEqual([]);
    expect(await rows("SELECT actor_id FROM audit_log WHERE action = 'DOCUMENT_ATTACHED' AND entity_id = $1", [id])).toEqual([{ actor_id: test.s.officerA }]);
    // In the list of the case, waiting for the antivirus; the manager drops in the cases of the officers too.
    expect((await search('officerA', '', `case=${theirs}`)).items.map((item) => [item.id, item.state])).toEqual([[id, 'SCANNING']]);
    expect((await filed((await dropped('manager', theirs, PNG, 'image/png')).id))?.case_id).toBe(theirs);
  });

  it('is an invoice of the case when its text names exactly one of its invoices, evidence otherwise', async () => {
    const id = await makeCase(test.s.officerA, 'DD-2026-0101');
    await rows(
      "INSERT INTO case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents) VALUES ($1, $2, 'DD-2026-0102', '2026-09-01', '2026-10-01', 1000, 1000)",
      [id, creditor],
    );
    const [first] = await rows<{ id: string }>("SELECT id FROM case_invoices WHERE number = 'DD-2026-0101'");
    // One invoice: its copy, which the debtor of the case downloads (question 271).
    expect(await filed((await dropped('officerA', id, PDF('(Facture DD-2026-0101) '))).id)).toEqual({
      case_id: id,
      invoice_id: first!.id,
      category: 'INVOICE',
    });
    for (const [file, type] of [
      [PDF('(Factures DD-2026-0101 et DD-2026-0102) '), 'application/pdf'],
      [PDF('(Bon de livraison signé) '), 'application/pdf'],
      [PNG, 'image/png'],
    ] as const)
      expect(await filed((await dropped('officerA', id, file, type)).id)).toEqual({ case_id: id, invoice_id: null, category: 'EVIDENCE' });
  });

  it('only in an open case one acts on, checked before anything is kept', async () => {
    const officers = await makeCase(test.s.officerA, 'DD-2026-0201');
    const closed = await makeCase(test.s.officerA, 'DD-2026-0202');
    await rows("UPDATE cases SET status = 'SETTLED', closed_on = current_date WHERE id = $1", [closed]);
    const before = await count();
    // The Director reads the case of an officer without acting on it; another officer does not even see it.
    expect(await drop('director', officers, PDF())).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    expect(await drop('officerB', officers, PDF())).toMatchObject({ status: 404, body: { code: 'NOT_FOUND' } });
    expect((await drop('officerA', randomUUID(), PDF())).status).toBe(404);
    expect((await drop('officerA', 'dossier', PDF())).status).toBe(404);
    // A closed case takes nothing more, whatever the file.
    expect(await drop('officerA', closed, PDF())).toMatchObject({ status: 409, body: { code: 'CASE_CLOSED' } });
    expect((await drop('officerA', closed, text('texte'), 'text/plain')).status).toBe(409);
    expect((await drop('officerA', officers, text('texte'), 'text/plain')).status).toBe(415);
    expect(await count()).toBe(before);
    // The delegated Developer drops in the cases he acts on for the Director (question 410); without a case, below.
    expect((await drop('developer', officers, PDF())).status).toBe(200);
  });
});

describe('« Documents à classer » for the Developer acting for the Director (question 410)', () => {
  const cases = async (as: string, id: string, query: string) => {
    const answer = await test.call('POST', `/staff/documents/${id}/cases`, { as, body: { query } });
    return answer.status === 200 ? documentCases.parse(answer.body).items.map((item) => item.id) : answer.status;
  };
  const attach = async (as: string, id: string, caseId: string) =>
    (await test.call('POST', `/staff/documents/${id}/attach`, { as, body: { caseId }, headers: { 'idempotency-key': randomUUID() } })).status;
  /** The Developer straight in the database: acting for the Director, with a delegation, or not. */
  const asDeveloper = <T>(actingFor: 'ADMINISTRATIVE' | 'TECHNICAL' | undefined, work: (tx: Transaction) => Promise<T>) =>
    test.pool
      .run(
        { kind: 'staff', userId: test.s.developer, role: 'DEVELOPER', delegations: ['TECHNICAL', 'ADMINISTRATIVE'], ...(actingFor ? { actingFor } : {}) },
        work,
      )
      .catch((error: unknown) => databaseCode(error) ?? String(error));
  const both = (id: string) => ({ actor_id: test.s.developer, on_behalf_of_id: test.s.director, id });

  it('drops one of no case, sees those of the others as the manager, and files them in a case of an officer or of the manager', async () => {
    const ofOfficer = await makeCase(test.s.officerA, 'RD-2026-0001');
    const ofManager = await makeCase(test.s.manager, 'RD-2026-0002');
    await makeCase(test.s.director, 'RD-2026-0003');
    // His own, to be filed: in his name, and the audit says for whom.
    const mine = await imported('developer', PDF());
    expect(mine.status).toBe('TO_FILE');
    expect(await rows('SELECT author_id, case_id FROM documents WHERE id = $1', [mine.id])).toEqual([{ author_id: test.s.developer, case_id: null }]);
    expect(
      await rows("SELECT actor_id, on_behalf_of_id, entity_id AS id FROM audit_log WHERE action = 'DOCUMENT_TO_FILE' AND entity_id = $1", [mine.id]),
    ).toEqual([both(mine.id)]);
    // That of an officer, as the manager sees it; the open cases he acts on are offered, never one of a Director.
    const theirs = await imported('officerA', PDF());
    expect((await list('developer')).items.map((item) => item.id)).toEqual(expect.arrayContaining([mine.id, theirs.id]));
    expect(new Set((await cases('developer', theirs.id, 'RD-2026')) as string[])).toEqual(new Set([ofOfficer, ofManager]));
    expect(await attach('developer', theirs.id, ofOfficer)).toBe(204);
    expect(await attach('developer', mine.id, ofManager)).toBe(204);
    for (const [id, caseId] of [
      [theirs.id, ofOfficer],
      [mine.id, ofManager],
    ] as const) {
      expect(await rows('SELECT case_id, filed_by FROM documents WHERE id = $1', [id])).toEqual([{ case_id: caseId, filed_by: test.s.developer }]);
      expect(await rows("SELECT actor_id, on_behalf_of_id, case_id AS id FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_FILED'", [caseId])).toEqual([
        both(caseId),
      ]);
      expect(await rows("SELECT actor_id, on_behalf_of_id, entity_id AS id FROM audit_log WHERE action = 'DOCUMENT_FILED' AND entity_id = $1", [id])).toEqual([
        both(id),
      ]);
    }
    // The history of the case shows both names.
    const { history } = (await test.call('GET', `/staff/cases/${ofOfficer}`, { as: 'officerA' })).body as {
      history: { title: string; actor: string; onBehalfOf: string | null }[];
    };
    expect(history.map((entry) => [entry.title, entry.actor, entry.onBehalfOf])).toContainEqual(['Document rattaché au dossier', 'Devon Test', 'Dora Test']);
  });

  it('never without the delegation, once it is withdrawn, nor in a case of a Director, by the API and by PostgreSQL', async () => {
    const ofOfficer = await makeCase(test.s.officerA, 'RE-2026-0001');
    const ofDirector = await makeCase(test.s.director, 'RE-2026-0002');
    const { id } = await imported('officerA', PDF());
    // Without the delegation, the route lets nothing through.
    expect((await send('developerAlone', PDF())).status).toBe(403);
    expect(await cases('developerAlone', id, 'RE-2026')).toBe(403);
    expect(await attach('developerAlone', id, ofOfficer)).toBe(403);
    // Nor does PostgreSQL without acting for the Director: he sees no document of another to file, and files none.
    for (const actingFor of [undefined, 'TECHNICAL'] as const) {
      expect(await asDeveloper(actingFor, (tx) => tx.document.count({ where: { id } })), actingFor).toBe(0);
      expect(await asDeveloper(actingFor, (tx) => tx.$executeRaw`SELECT app.file_document(${id}::uuid, ${ofOfficer}::uuid)`), actingFor).toBe('LG409');
    }
    // Withdrawn by the Director, the session still naming it: refused from the start of the transaction.
    const [withdrawn] = await rows<{ granted_by: string }>(
      "UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE kind = 'ADMINISTRATIVE' AND delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL RETURNING granted_by",
    );
    try {
      expect((await send('developer', PDF())).status).toBe(403);
      expect(await attach('developer', id, ofOfficer)).toBe(403);
    } finally {
      await rows("INSERT INTO delegations (kind, delegate_role, granted_by) VALUES ('ADMINISTRATIVE', 'DEVELOPER', $1)", [withdrawn!.granted_by]);
    }
    // A case of a Director: neither offered nor found, and PostgreSQL refuses it.
    expect(await cases('developer', id, 'RE-2026')).toEqual([ofOfficer]);
    expect(await attach('developer', id, ofDirector)).toBe(404);
    expect(await asDeveloper('ADMINISTRATIVE', (tx) => tx.$executeRaw`SELECT app.file_document(${id}::uuid, ${ofDirector}::uuid)`)).toBe('LG409');
    expect(await rows('SELECT case_id FROM documents WHERE id = $1', [id])).toEqual([{ case_id: null }]);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'DOCUMENT_FILED' AND entity_id = $1", [id])).toEqual([]);
  });
});

describe('« Corbeille » (17/12/2026)', () => {
  const put = (as: string, id: string, what: 'trash' | 'restore') =>
    test.call('POST', `/staff/documents/${id}/${what}`, { as, headers: { 'idempotency-key': randomUUID() } });
  const trashed = async (as: string) => {
    const answer = await test.call('GET', '/staff/documents/trash', { as });
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return documentTrash.parse(answer.body).items;
  };

  it('takes a document out of every list, gives it back, then erases it after 30 days', async () => {
    const id = await makeCase(test.s.officerA, 'CH-2026-5151');
    const { id: document } = await imported('officerA', PDF('(CH-2026-5151) '));
    // Not while ClamAV reads it.
    expect(await put('manager', document, 'trash')).toMatchObject({ status: 409, body: { code: 'NOT_SCANNED' } });
    await worker.run();
    // A claims officer never empties a list; the manager acts on the cases of the officers.
    expect((await list('officerA')).items.find((item) => item.id === document)).toMatchObject({ trash: null });
    expect((await list('manager')).items.find((item) => item.id === document)).toMatchObject({ trash: 'ALLOWED' });
    expect((await put('officerA', document, 'trash')).status).toBe(403);
    expect((await put('manager', document, 'trash')).status).toBe(204);
    // Out of every list, the officer's too, and out of reach of the team; in « Corbeille » of whoever may restore it.
    expect((await list('manager')).items.map((item) => item.id)).not.toContain(document);
    expect((await list('officerA')).items.map((item) => item.id)).not.toContain(document);
    expect((await test.call('GET', `/staff/documents/${document}/file`, { as: 'officerA' })).status).toBe(404);
    expect(await trashed('officerA')).toEqual([]);
    const [shown] = (await trashed('manager')).filter((item) => item.id === document);
    expect(shown).toMatchObject({ caseId: id, debtor: 'Paul Meunier', creditor: 'Crédit Horizon' });
    expect(await rows("SELECT title FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_TRASHED'", [id])).toEqual([
      { title: 'Document mis à la corbeille' },
    ]);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'DOCUMENT_TRASHED' AND entity_id = $1", [document])).toHaveLength(1);
    // The team cannot write it by hand.
    const manager = { kind: 'staff', userId: test.s.manager, role: 'COLLECTION_MANAGER', delegations: [] } as const;
    await expect(
      test.app.get(Database).run(manager, (tx) => tx.$executeRaw`UPDATE documents SET trashed_at = NULL WHERE id = ${document}::uuid`),
    ).rejects.toThrow(/permission denied/u);
    // « Annuler » or « Restaurer »: back where it was, once.
    expect((await put('manager', document, 'restore')).status).toBe(204);
    expect((await put('manager', document, 'restore')).status).toBe(404);
    expect((await list('officerA')).items.map((item) => item.id)).toContain(document);
    expect(await rows("SELECT 1 FROM case_events WHERE case_id = $1 AND kind = 'DOCUMENT_RESTORED'", [id])).toHaveLength(1);
    // 30 days in the trash: erased by the night, its file with the documents erased.
    expect((await put('manager', document, 'trash')).status).toBe(204);
    await rows("UPDATE documents SET trashed_at = now() - interval '29 days' WHERE id = $1", [document]);
    await rows('SELECT app.purge_trash()');
    expect(await rows('SELECT purged_at IS NULL AS kept FROM documents WHERE id = $1', [document])).toEqual([{ kept: true }]);
    await rows("UPDATE documents SET trashed_at = now() - interval '31 days' WHERE id = $1", [document]);
    await rows('SELECT app.purge_trash()');
    expect(await rows('SELECT purged_at IS NOT NULL AS erased, original_name FROM documents WHERE id = $1', [document])).toEqual([
      { erased: true, original_name: 'piece-supprimee' },
    ]);
    expect((await trashed('manager')).map((item) => item.id)).not.toContain(document);
  });

  it('keeps what the creditor saw, and the Director acts on their own cases only', async () => {
    await makeCase(test.s.officerA, 'CH-2026-5252');
    const { id: document } = await imported('officerA', PDF('(CH-2026-5252) '));
    await worker.run();
    expect((await list('director')).items.find((item) => item.id === document)).toMatchObject({ trash: null });
    expect((await put('director', document, 'trash')).status).toBe(403);
    expect((await share('manager', document)).status).toBe(204);
    expect((await list('manager')).items.find((item) => item.id === document)).toMatchObject({ trash: 'COMMUNICATED' });
    expect(await put('manager', document, 'trash')).toMatchObject({ status: 409, body: { code: 'COMMUNICATED' } });
  });
});
