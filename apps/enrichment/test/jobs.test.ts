import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCsv } from '../src/csv/read';
import type { Source } from '../src/enrich/source';
import { webhookSecret } from '../src/jobs/notifier';
import { JobRunner } from '../src/jobs/runner';
import { JobStore } from '../src/jobs/store';
import { Vault } from '../src/crypto/vault';
import type { Hop } from '../src/net/safe-fetch';
import { openDatabase } from '../src/storage/database';
import { startService, TEST_HASH_KEY, type TestService } from './app';

let service: TestService | undefined;
afterEach(async () => {
  vi.useRealTimers();
  await service?.close();
  service = undefined;
});

/** Finds the phone of every company but « Muet », whose source is out of order, and an e-mail. */
const website = (trouble: { down: boolean } = { down: false }): Source => ({
  id: 'website',
  provides: ['phone', 'genericEmail'],
  applies: ({ record }) => record.company !== undefined,
  run: async (context) => {
    if (context.record.company === 'Muet' && trouble.down) throw new Error('down');
    context.report('phone', { value: '+33199001234', method: 'tel-link', confidence: 0.95, verifies: true });
    context.report('genericEmail', { value: 'contact@exemple.fr', method: 'published', confidence: 0.95, verifies: true });
  },
});

/** Read loosely: the tests say what they expect of it. */
type Answer = { status?: string; done?: number; error?: unknown; results: { state: string; refusedBy?: string; fields: Record<string, unknown> }[] };
const bearer = (token: string) => ({ Authorization: `Bearer ${token}` });
const post = (token: string, path: string, body: unknown) =>
  fetch(`${service!.url}${path}`, { method: 'POST', headers: { ...bearer(token), 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const upload = (token: string, body: string | Buffer, query = '', type = 'text/csv') =>
  fetch(`${service!.url}/v1/jobs/csv${query}`, {
    method: 'POST',
    headers: { ...bearer(token), 'Content-Type': type },
    body: typeof body === 'string' ? body : new Uint8Array(body),
  });
const read = async (token: string, id: string, query = '') =>
  (await fetch(`${service!.url}/v1/jobs/${id}${query}`, { headers: bearer(token) })).json() as Promise<Answer>;
const finished = async (token: string, id: string) => {
  await vi.waitFor(async () => expect((await read(token, id)).status).toBe('FINISHED'), { timeout: 5_000 });
  return read(token, id);
};

async function start(env: Record<string, string> = {}, options: { source?: Source; hops?: Hop[]; status?: () => number } = {}) {
  service = await startService(
    env,
    undefined,
    [[options.source ?? website()]],
    {},
    {
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: async (hop) => {
        options.hops?.push(hop);
        return { status: options.status?.() ?? 200, headers: {}, body: Buffer.alloc(0), truncated: false };
      },
    },
  );
  service.parts.runner.start();
  return service;
}

describe('a batch', () => {
  it('is accepted at once, worked through, and read by the key that sent it alone', async () => {
    const { keys } = await start();
    const { token } = keys.create({ name: 'crm' });
    const other = keys.create({ name: 'autre' }).token;
    const response = await post(token, '/v1/enrich/batch', { records: [{ reference: 'A1', company: 'Exemple' }, { lastName: 'Seul' }, { company: 'Deux' }] });
    expect(response.status).toBe(202);
    const job = (await response.json()) as { id: string };
    expect(job).toMatchObject({ kind: 'batch', total: 3 });
    const done = await finished(token, job.id);
    expect(done).toMatchObject({ done: 3, total: 3 });
    expect(done.results[0]).toMatchObject({ index: 0, reference: 'A1', state: 'DONE', complete: true, fields: { phone: { value: '+33199001234' } } });
    expect(done.results[1]).toEqual({ index: 1, state: 'UNUSABLE' });
    expect((await read(token, job.id, '?offset=2&limit=1')).results).toHaveLength(1);
    expect(await read(other, job.id)).toEqual({ error: { code: 'NOT_FOUND' } });
    expect((await fetch(`${service!.url}/v1/jobs/${job.id}`)).status).toBe(401);
  });

  it('is told apart by the mark of the person a client works for', async () => {
    const { keys, parts } = await start();
    const { token } = keys.create({ name: 'espace' });
    const as = (mark: string | null, path = '', init: RequestInit = {}) =>
      fetch(`${service!.url}/v1/jobs${path}`, {
        ...init,
        headers: { ...bearer(token), ...(mark ? { 'Enrichment-Owner': mark } : {}), ...(init.body ? { 'Content-Type': 'text/csv' } : {}) },
      });
    const sent = await as('marie', '/csv', { method: 'POST', body: 'societe\nExemple\n' });
    expect(sent.status).toBe(202);
    const { id } = (await sent.json()) as { id: string };
    const listed = async (mark: string | null) => ((await (await as(mark)).json()) as { jobs: { id: string }[] }).jobs.map((job) => job.id);
    expect(await listed('marie')).toEqual([id]);
    expect(await listed('paul')).toEqual([]);
    expect(await listed(null)).toEqual([]);
    for (const path of [`/${id}`, `/${id}/csv`]) for (const mark of ['paul', null]) expect((await as(mark, path)).status).toBe(404);
    expect((await as('paul', `/${id}`, { method: 'DELETE' })).status).toBe(404);
    expect((await as('not a mark')).status).toBe(422);
    expect(JSON.stringify(parts.jobs.of(keys.list()[0]!.id, parts.digests.of('job-owner', 'marie')))).not.toContain('marie');
    expect((await as('marie', `/${id}`, { method: 'DELETE' })).status).toBe(204);
  });

  it('refuses what is malformed, too long, or too much at once', async () => {
    const { keys } = await start({ ENRICHMENT_JOBS_MAX_RECORDS: '2' });
    const { token } = keys.create({ name: 'crm' });
    const wrong = await post(token, '/v1/enrich/batch', { records: [{ company: 'A' }, { company: 'Exemple', salary: 1 }] });
    expect(wrong.status).toBe(422);
    expect(await wrong.text()).not.toContain('Exemple');
    expect((await post(token, '/v1/enrich/batch', { records: [] })).status).toBe(422);
    expect((await post(token, '/v1/enrich/batch', { records: Array(3).fill({ company: 'Exemple' }) })).status).toBe(413);
  });

  it('erases a job on demand', async () => {
    const { keys, db } = await start();
    const { token } = keys.create({ name: 'crm' });
    const { id } = (await (await post(token, '/v1/enrich/batch', { records: [{ company: 'Exemple' }] })).json()) as { id: string };
    await finished(token, id);
    expect((await fetch(`${service!.url}/v1/jobs/${id}`, { method: 'DELETE', headers: bearer(token) })).status).toBe(204);
    expect(db.prepare('SELECT COUNT(*) AS count FROM job_items').get()).toEqual({ count: 0 });
    expect(await read(token, id)).toEqual({ error: { code: 'NOT_FOUND' } });
  });

  it('keeps nothing readable in the file, nor in the log', async () => {
    const { keys, db, logs } = await start();
    const { token } = keys.create({ name: 'crm' });
    const { id } = (await (
      await post(token, '/v1/enrich/batch', { records: [{ reference: 'REF-SECRETE', company: 'Fictive Discrète', lastName: 'Dubreuil' }] })
    ).json()) as { id: string };
    await finished(token, id);
    const rows = [...db.prepare('SELECT * FROM jobs').all(), ...db.prepare('SELECT * FROM job_items').all()];
    const dump = rows
      .map((row) =>
        Object.values(row)
          .map((value) => (value instanceof Uint8Array ? Buffer.from(value).toString('latin1') : String(value)))
          .join(' '),
      )
      .join(' ');
    for (const text of ['Discrète', 'Dubreuil', 'REF-SECRETE', '+33199001234', 'contact@exemple.fr']) {
      expect(dump).not.toContain(text);
      expect(logs.join('')).not.toContain(text);
    }
  });

  it('withholds what was refused since the job ended', async () => {
    const { keys, optOut } = await start();
    const { token } = keys.create({ name: 'crm' });
    const { id } = (await (await post(token, '/v1/enrich/batch', { records: [{ company: 'Exemple' }, { company: 'Deux', website: 'deux.fr' }] })).json()) as {
      id: string;
    };
    await finished(token, id);
    optOut.add('email', 'contact@exemple.fr', 'k');
    optOut.add('domain', 'deux.fr', 'k');
    const { results } = await read(token, id);
    expect(results[0]?.fields.genericEmail).toMatchObject({ value: null, status: 'OPTED_OUT' });
    expect(results[0]?.fields.phone).toMatchObject({ value: '+33199001234' });
    expect(results[1]).toMatchObject({ refusedBy: 'OPT_OUT_LIST', fields: { phone: { value: null } } });
  });
});

describe('a CSV file', () => {
  it('comes back with its columns, what was found, and where', async () => {
    const { keys } = await start();
    const { token } = keys.create({ name: 'equipe' });
    const response = await upload(token, readFileSync(new URL('../exemples/fiches.csv', import.meta.url)));
    expect(response.status).toBe(202);
    const job = (await response.json()) as { id: string };
    expect(job).toMatchObject({ kind: 'csv', total: 5, columns: { company: 'Société', email: 'E-mail', siret: 'SIRET' } });
    await finished(token, job.id);
    const file = await fetch(`${service!.url}/v1/jobs/${job.id}/csv`, { headers: bearer(token) });
    expect(file.headers.get('content-type')).toBe('text/csv; charset=utf-8');
    expect(file.headers.get('content-disposition')).toBe(`attachment; filename="enrichissement-${job.id}.csv"`);
    const bytes = Buffer.from(await file.arrayBuffer());
    expect([...bytes.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const table = readCsv(bytes.toString('utf8'), 10);
    expect(table.rows[0]?.slice(0, 2)).toEqual(['F-001', 'Café des Tests Élégants']);
    const phone = table.header.indexOf('Téléphone (enrichi)');
    // Given: kept as written. Absent: found.
    expect(table.rows.map((row) => row[phone])).toEqual(['01 99 00 12 34', '+33199001234', '+33199005678', '', '']);
    expect(table.rows[4]?.[table.header.indexOf('Enrichissement')]).toBe('ligne inexploitable');
    const plain = await (await fetch(`${service!.url}/v1/jobs/${job.id}/csv?format=plain`, { headers: bearer(token) })).text();
    expect(plain).toContain('enriched_phone');
  });

  it('is refused with the reason, never with its content', async () => {
    const { keys } = await start({ ENRICHMENT_JOBS_MAX_RECORDS: '1' });
    const { token } = keys.create({ name: 'equipe' });
    const refusal = async (body: string, query?: string, type?: string) => {
      const response = await upload(token, body, query, type);
      return [response.status, await response.json()];
    };
    expect(await refusal('Prénom;Nom\nMarie;Dubreuil')).toEqual([422, { error: expect.objectContaining({ code: 'CSV_COLUMNS' }) }]);
    expect(await refusal('Société\n"A')).toEqual([422, { error: { code: 'CSV_UNREADABLE', problem: 'quotes', line: 2 } }]);
    expect(await refusal('Société\nA\nB')).toEqual([422, { error: { code: 'CSV_UNREADABLE', problem: 'too-many-rows', line: null } }]);
    expect(await refusal('Société')).toEqual([422, { error: { code: 'CSV_UNREADABLE', problem: 'empty', line: null } }]);
    expect((await refusal('Client\nA', '?columns=company:Absente'))[0]).toBe(422);
    expect((await refusal('Société\nA', '?nom=Dubreuil'))[0]).toBe(422);
    expect((await refusal('Société\nA', '', 'text/plain'))[0]).toBe(415);
    expect((await upload(token, 'Donneur\nA', '?columns=company:Donneur')).status).toBe(202);
  });

  it('cannot be fetched before the end', async () => {
    const { keys } = await start({}, { source: { ...website(), run: () => new Promise(() => {}) } });
    const { token } = keys.create({ name: 'equipe' });
    const { id } = (await (await upload(token, 'Société\nExemple')).json()) as { id: string };
    const response = await fetch(`${service!.url}/v1/jobs/${id}/csv`, { headers: bearer(token) });
    expect([response.status, await response.json()]).toEqual([409, { error: { code: 'JOB_NOT_FINISHED', done: 0, total: 1 } }]);
  });
});

describe('the notice of a finished job', () => {
  const hook = 'https://n8n.exemple.fr/webhook/abc';

  it('goes to the allowed origin, signed, and says nothing of what was found', async () => {
    const hops: Hop[] = [];
    const { keys, parts } = await start({}, { hops });
    const { token, key } = keys.create({ name: 'n8n', webhookOrigin: 'https://n8n.exemple.fr' });
    const { id } = (await (await post(token, '/v1/enrich/batch', { records: [{ company: 'Exemple' }], webhook: hook })).json()) as { id: string };
    await vi.waitFor(() => expect(hops).toHaveLength(1), { timeout: 5_000 });
    const [hop] = hops;
    expect(hop?.url.href).toBe(hook);
    const body = String(hop?.body);
    expect(JSON.parse(body)).toEqual({ event: 'job.finished', job: { id, total: 1, finishedAt: expect.any(String) } });
    const [, seconds, digest] = /^t=(\d+),v1=([0-9a-f]{64})$/u.exec(hop?.headers['X-Legarec-Signature'] ?? '') ?? [];
    expect(createHmac('sha256', webhookSecret(parts.digests, key.id)).update(`${seconds}.${body}`).digest('hex')).toBe(digest);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(parts.jobs.notices()).toEqual([]);
  });

  it('is refused anywhere else', async () => {
    const { keys } = await start();
    const { token } = keys.create({ name: 'n8n', webhookOrigin: 'https://n8n.exemple.fr' });
    const none = keys.create({ name: 'sans' }).token;
    const ask = (key: string, webhook: string) => post(key, '/v1/enrich/batch', { records: [{ company: 'Exemple' }], webhook });
    for (const webhook of [
      'https://ailleurs.fr/x',
      'http://n8n.exemple.fr/x',
      'https://n8n.exemple.fr:8443/x',
      'https://n8n.exemple.fr@ailleurs.fr/x',
      'https://127.0.0.1/x',
    ])
      expect((await ask(token, webhook)).status).toBe(422);
    expect((await ask(none, hook)).status).toBe(422);
  });

  it('is tried again when it fails, and not after the key is revoked', async () => {
    const hops: Hop[] = [];
    const { keys, parts, db } = await start({}, { hops, status: () => 500 });
    const { token } = keys.create({ name: 'n8n', webhookOrigin: 'https://n8n.exemple.fr' });
    await post(token, '/v1/enrich/batch', { records: [{ company: 'Exemple' }], webhook: hook });
    await vi.waitFor(() => expect(db.prepare('SELECT notices FROM jobs').get()).toEqual({ notices: 1 }), { timeout: 5_000 });
    expect(hops).toHaveLength(1);
    db.exec(`UPDATE jobs SET notice_at = '2000-01-01'`);
    await vi.waitFor(() => expect(hops).toHaveLength(2), { timeout: 5_000 });
    keys.revoke('n8n');
    db.exec(`UPDATE jobs SET notice_at = '2000-01-01'`);
    await vi.waitFor(() => expect(db.prepare('SELECT notice_at FROM jobs').get()).toEqual({ notice_at: null }), { timeout: 5_000 });
    expect(hops).toHaveLength(2);
    expect(parts.jobs.notices()).toEqual([]);
  });
});

describe('the work in the background', () => {
  it('asks again later what could not be had, and keeps what was found', async () => {
    const trouble = { down: true };
    const { keys, db } = await start({}, { source: website(trouble) });
    const { token } = keys.create({ name: 'crm' });
    const { id } = (await (await post(token, '/v1/enrich/batch', { records: [{ company: 'Muet' }] })).json()) as { id: string };
    await vi.waitFor(async () => expect((await read(token, id)).results[0]?.fields?.phone).toMatchObject({ status: 'UNKNOWN', retryable: true }), {
      timeout: 5_000,
    });
    expect(await read(token, id)).toMatchObject({ status: 'RUNNING', done: 0 });
    trouble.down = false;
    db.exec(`UPDATE job_items SET next_at = '2000-01-01'`);
    expect((await finished(token, id)).results[0]?.fields.phone).toMatchObject({ status: 'VERIFIED' });
  });

  it('gives up after three attempts', async () => {
    const { keys, db } = await start({}, { source: website({ down: true }) });
    const { token } = keys.create({ name: 'crm' });
    const { id } = (await (await post(token, '/v1/enrich/batch', { records: [{ company: 'Muet' }] })).json()) as { id: string };
    for (const attempts of [1, 2]) {
      await vi.waitFor(() => expect(db.prepare('SELECT attempts, state FROM job_items').get()).toEqual({ attempts, state: 'WAITING' }), { timeout: 5_000 });
      db.exec(`UPDATE job_items SET next_at = '2000-01-01'`);
    }
    expect((await finished(token, id)).results[0]).toMatchObject({ state: 'DONE', fields: { phone: { status: 'UNKNOWN' } } });
  });

  it('serves the jobs in turn, goes on after a stop, and forgets after the retention', async () => {
    service = await startService();
    const { db, parts, keys } = service;
    const { key } = keys.create({ name: 'crm' });
    const items = (company: string, count: number) => Array.from({ length: count }, () => ({ record: { company, country: 'FR' } }));
    const job = (company: string, count: number) =>
      parts.jobs.create({ keyId: key.id, owner: null, overwrite: false, webhook: null, items: items(company, count) });
    const large = job('Grand', 5);
    job('Petit', 2);
    expect([1, 2, 3, 4].map(() => parts.jobs.take()?.input.record?.company)).toEqual(['Grand', 'Petit', 'Grand', 'Petit']);
    // The process died there: what was running starts again.
    parts.jobs.recover();
    expect(parts.jobs.waiting()).toBe(7);
    expect(parts.jobs.take()).not.toBeNull();
    const inAMonth = new JobStore(db, new Vault(TEST_HASH_KEY), 30, () => new Date(Date.parse(large.createdAt) + 30 * 86_400_000 + 60_000));
    expect(inAMonth.purge()).toBe(2);
    expect(db.prepare('SELECT COUNT(*) AS count FROM job_items').get()).toEqual({ count: 0 });
  });

  it('closes a record that makes the service fall each time, and erases a job it can no longer read', async () => {
    const { parts, keys } = await start();
    await parts.runner.stop();
    const key = keys.create({ name: 'crm' }).key;
    const db = openDatabase(':memory:');
    const create = (store: JobStore) =>
      store.create({ keyId: key.id, owner: null, overwrite: false, webhook: null, items: [{ record: { company: 'Exemple', country: 'FR' } }] });
    const store = new JobStore(db, new Vault(TEST_HASH_KEY), 30);
    const { id } = create(store);
    let falls = 0;
    while (store.take()) {
      falls += 1;
      store.recover();
    }
    expect(falls).toBe(4);
    expect(store.get(id)?.finishedAt).not.toBeNull();
    const lost = create(store).id;
    const unreadable = vi.fn();
    const later = new JobStore(db, new Vault('another-hash-key-0123456789abcdefgh'), 30, undefined, unreadable);
    expect(later.take()).toBeNull();
    expect(unreadable).toHaveBeenCalledTimes(1);
    expect(later.get(lost)).toBeNull();
  });

  it('lets go of what runs when the service stops', async () => {
    service = await startService({}, undefined, [[{ ...website(), run: () => new Promise<void>(() => {}) }]]);
    const { parts, keys, db } = service;
    const { key } = keys.create({ name: 'crm' });
    parts.jobs.create({ keyId: key.id, owner: null, overwrite: false, webhook: null, items: [{ record: { company: 'Exemple', country: 'FR' } }] });
    const runner = new JobRunner({
      store: parts.jobs,
      enricher: parts.enricher,
      logger: { debug() {}, info() {}, warn() {}, error() {} },
      concurrency: 1,
      recordTimeoutMs: 60_000,
    });
    runner.start();
    expect(db.prepare('SELECT state FROM job_items').get()).toEqual({ state: 'RUNNING' });
    await runner.stop();
    expect(db.prepare('SELECT state, attempts FROM job_items').get()).toEqual({ state: 'WAITING', attempts: 0 });
  });
});

describe('the contract', () => {
  it('is shown behind a key, only where it is asked for', async () => {
    const hidden = await start();
    const { token } = hidden.keys.create({ name: 'crm' });
    expect((await fetch(`${hidden.url}/v1/openapi.json`, { headers: bearer(token) })).status).toBe(404);
    await hidden.close();
    const shown = await start({ ENRICHMENT_DOCS: 'true' });
    expect((await fetch(`${shown.url}/v1/openapi.json`)).status).toBe(401);
    const contract = (await (await fetch(`${shown.url}/v1/openapi.json`, { headers: bearer(shown.keys.create({ name: 'crm' }).token) })).json()) as {
      paths: object;
    };
    expect(Object.keys(contract.paths)).toEqual(
      expect.arrayContaining(['/v1/enrich', '/v1/enrich/batch', '/v1/jobs/csv', '/v1/jobs/{id}', '/v1/jobs/{id}/csv', '/v1/optout', '/health']),
    );
  });
});
