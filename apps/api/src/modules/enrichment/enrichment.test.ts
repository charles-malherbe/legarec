import { enrichmentJobs, enrichmentStarted } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Vault } from '../vault/vault';

const KEY = `lgr_${'a'.repeat(43)}`;
const JOB = {
  id: randomUUID(),
  kind: 'csv',
  status: 'RUNNING',
  total: 3,
  done: 1,
  createdAt: '2026-12-19T09:00:00.000Z',
  finishedAt: null,
  expiresAt: '2027-01-18T09:00:00.000Z',
};
interface Seen {
  method?: string | undefined;
  path?: string | undefined;
  headers: IncomingMessage['headers'];
  body: string;
}
let test: TestApp;
let service: Server;
let seen: Seen[] = [];
let answer: { status: number; body: unknown };

beforeAll(async () => {
  service = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      seen.push({ method: request.method, path: request.url, headers: request.headers, body: Buffer.concat(chunks).toString() });
      response.statusCode = answer.status;
      response.end(typeof answer.body === 'string' ? answer.body : JSON.stringify(answer.body));
    });
  });
  await new Promise<void>((resolve) => service.listen(0, '127.0.0.1', resolve));
  test = await startApp([], { env: { ENRICHMENT_URL: `http://127.0.0.1:${(service.address() as AddressInfo).port}`, ENRICHMENT_API_KEY: KEY } });
});
afterAll(async () => {
  await test.stop();
  service.close();
});
beforeEach(() => {
  seen = [];
  answer = { status: 200, body: { jobs: [JOB] } };
});
const file = (as: string, text = 'societe;siren\r\nMarie Fictive;\r\n') =>
  test.call('POST', '/staff/enrichment/jobs', {
    as,
    file: new TextEncoder().encode(text),
    headers: { 'content-type': 'text/csv', 'idempotency-key': randomUUID() },
  });
const audited = async (action: string) =>
  (await test.database.admin.query<{ params: unknown }>('SELECT params FROM audit_log WHERE action = $1', [action])).rows.map((row) => row.params);

describe('Enrichissement', () => {
  it('hands the file over under the mark of the colleague, and gives the job back', async () => {
    answer = { status: 202, body: { ...JOB, columns: { company: 'societe' } } };
    const sent = await file('director');
    expect(sent.status).toBe(200);
    expect(enrichmentStarted.parse(sent.body)).toMatchObject({ id: JOB.id, total: 3, columns: { company: 'societe' } });
    expect(seen[0]).toMatchObject({ method: 'POST', path: '/v1/jobs/csv', body: 'societe;siren\r\nMarie Fictive;\r\n' });
    expect(seen[0]?.headers).toMatchObject({ authorization: `Bearer ${KEY}`, 'enrichment-owner': test.s.director, 'content-type': 'text/csv' });
    expect(await audited('ENRICHMENT_SENT')).toEqual([{ count: 3 }]);
    expect(test.logs.join('')).not.toMatch(/Marie|lgr_/u);
  });

  it('lists the files of each one under their own mark', async () => {
    const listed = await test.call('GET', '/staff/enrichment/jobs', { as: 'manager' });
    expect(enrichmentJobs.parse(listed.body)).toMatchObject({ connected: true, jobs: [{ id: JOB.id, done: 1 }] });
    await test.call('GET', '/staff/enrichment/jobs', { as: 'director' });
    expect(new Set(seen.map((item) => item.headers['enrichment-owner'])).size).toBe(2);
  });

  it('gives the completed file under a neutral name, and erases it', async () => {
    answer = { status: 200, body: 'societe;siren;siren_statut\r\n' };
    const given = await test.call('GET', `/staff/enrichment/jobs/${JOB.id}/file`, { as: 'director' });
    expect(given.status).toBe(200);
    expect(given.headers.get('content-disposition')).toBe('attachment; filename="enrichissement.csv"');
    expect(await audited('ENRICHMENT_DOWNLOADED')).toHaveLength(1);
    answer = { status: 204, body: '' };
    const removed = await test.call('DELETE', `/staff/enrichment/jobs/${JOB.id}`, { as: 'director', headers: { 'idempotency-key': randomUUID() } });
    expect(removed.status).toBe(204);
    expect(seen.at(-1)).toMatchObject({ method: 'DELETE', path: `/v1/jobs/${JOB.id}` });
  });

  it('asks nothing of the service for a role that may not, nor for what is no identifier', async () => {
    for (const as of ['officerA', 'partnerA']) expect((await file(as)).status).toBe(403);
    expect((await test.call('GET', '/staff/enrichment/jobs/x..%2Fkeys/file', { as: 'director' })).status).toBe(404);
    expect(seen).toEqual([]);
    // The Developer may, as the Director (19/12/2026).
    expect((await test.call('GET', '/staff/enrichment/jobs', { as: 'developerAlone' })).status).toBe(200);
    expect(seen).toHaveLength(1);
  });

  it.each([
    [422, { error: { code: 'CSV_COLUMNS' } }, 422, 'CSV_COLUMNS'],
    [422, { error: { code: 'CSV_UNREADABLE', problem: 'quotes' } }, 422, 'CSV_UNREADABLE'],
    [422, { error: { code: 'CSV_UNREADABLE', problem: 'too-many-rows' } }, 422, 'CSV_TOO_LONG'],
    [429, { error: { code: 'QUEUE_FULL' } }, 429, 'ENRICHMENT_BUSY'],
    [401, { error: { code: 'UNAUTHORIZED' } }, 503, 'ENRICHMENT_UNAVAILABLE'],
    [500, 'broken', 503, 'ENRICHMENT_UNAVAILABLE'],
  ])('says a refusal of the service (%i %j) as %i %s', async (status, body, expected, code) => {
    answer = { status, body };
    const refused = await file('manager');
    expect(refused.status).toBe(expected);
    expect(refused.body).toMatchObject({ code });
  });

  it('sends the key of Secrets et clés rather than the one of the file, once it is saved', async () => {
    const id = randomUUID();
    const stored = `lgr_${'b'.repeat(43)}`;
    await test.database.admin.query("INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, 'ENRICHMENT_API_KEY', $2)", [
      id,
      new Vault(test.config).seal(id, stored),
    ]);
    try {
      expect((await test.call('GET', '/staff/enrichment/jobs', { as: 'manager' })).status).toBe(200);
      expect(seen[0]?.headers.authorization).toBe(`Bearer ${stored}`);
      // An address checked as it is typed, on the three portals, by whoever types it.
      seen = [];
      answer = {
        status: 200,
        body: {
          status: 'unknown',
          suggestion: null,
          checks: { syntax: true, domain_exists: true, mx_records: true, mx_hosts: [], smtp_check: 'skipped', disposable: false },
        },
      };
      for (const [path, as] of [
        ['/staff/email-check', 'officerA'],
        ['/partner/portal/email-check', 'partnerA'],
        ['/debtor/limited/email-check', undefined],
      ] as const) {
        const checked = await test.call('POST', path, {
          ...(as ? { as } : { headers: { 'x-forwarded-for': '203.0.113.8' } }),
          body: { email: 'a@exemple.fr' },
        });
        expect(checked.body).toMatchObject({ verdict: 'DOMAIN_OK' });
      }
      expect(seen.map((item) => item.headers.authorization)).toEqual(Array(3).fill(`Bearer ${stored}`));
      expect(test.logs.join('')).not.toContain(stored);
    } finally {
      await test.database.admin.query('DELETE FROM vault_secrets WHERE id = $1', [id]);
    }
  });
});

describe('an address checked as it is typed', () => {
  const CHECKS = { syntax: true, domain_exists: true, mx_records: true, mx_hosts: ['mx.exemple.fr'], smtp_check: 'skipped', disposable: false };
  const said = (status: string, checks: object = {}, suggestion: string | null = null) => {
    answer = { status: 200, body: { status, suggestion, checks: { ...CHECKS, ...checks } } };
  };
  const ask = (path: string, as?: string, email = 'marie.fictive@gmial.com') =>
    test.call('POST', path, { ...(as ? { as } : { headers: { 'x-forwarded-for': '203.0.113.7' } }), body: { email } });

  it.each([
    ['unknown', {}, 'DOMAIN_OK'],
    ['deliverable', { smtp_check: 'accepted' }, 'DELIVERABLE'],
    ['undeliverable', { domain_exists: false, mx_records: false }, 'NO_MAIL'],
    ['undeliverable', { smtp_check: 'rejected' }, 'REFUSED'],
    ['risky', { disposable: true }, 'DISPOSABLE'],
    ['unknown', { domain_exists: null, mx_records: null }, 'UNKNOWN'],
  ])('reads %s %j as %s', async (status, checks, verdict) => {
    said(status, checks);
    expect((await ask('/staff/email-check', 'officerA')).body).toEqual({ verdict, suggestion: null });
  });

  it('offers the domain most likely meant', async () => {
    said('unknown', {}, 'gmail.com');
    expect((await ask('/staff/email-check', 'officerA')).body).toEqual({ verdict: 'DOMAIN_OK', suggestion: 'marie.fictive@gmail.com' });
  });

  it('never asks the mailbox for someone outside the firm, and keeps the address out of the journals and of the URL', async () => {
    said('unknown');
    for (const [path, as] of [
      ['/staff/email-check', 'officerA'],
      ['/partner/portal/email-check', 'partnerA'],
      ['/debtor/limited/email-check', undefined],
    ] as const)
      expect((await ask(path, as)).status).toBe(200);
    expect(seen.map((item) => [item.path, JSON.parse(item.body)])).toEqual([
      ['/v1/verify', { email: 'marie.fictive@gmial.com' }],
      ['/v1/verify', { email: 'marie.fictive@gmial.com', smtp: false }],
      ['/v1/verify', { email: 'marie.fictive@gmial.com', smtp: false }],
    ]);
    expect(test.logs.join('')).not.toContain('marie.fictive');
  });

  it('says nothing when the service breaks down, and refuses what is no address without asking it', async () => {
    answer = { status: 500, body: 'broken' };
    expect((await ask('/partner/portal/email-check', 'partnerA')).body).toEqual({ verdict: 'UNKNOWN', suggestion: null });
    seen = [];
    expect((await ask('/partner/portal/email-check', 'partnerA', 'marie')).status).toBe(422);
    expect(seen).toEqual([]);
  });

  it('answers twenty times an hour to one network on the open page', async () => {
    said('unknown');
    const statuses: number[] = [];
    for (let count = 0; count < 21; count += 1)
      statuses.push(
        (await test.call('POST', '/debtor/limited/email-check', { headers: { 'x-forwarded-for': '203.0.113.99' }, body: { email: 'a@exemple.fr' } })).status,
      );
    expect(statuses.filter((status) => status === 200)).toHaveLength(20);
    expect(statuses.at(-1)).toBe(429);
  });
});
