import { secretsData, type SecretTestOutcome } from '@legarec/contracts';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { startMailWorker, type MailWorker } from '../../../test/worker';
import { SocieteContactsClient, type ContactsFetch } from '../../companies/societe-contacts';
import type { AppLogger } from '../../platform/logging/logger';
import type { JobDefinition } from '../../platform/queue/jobs';
import { secretTestJobs } from './secret-tests.jobs';
import { Vault } from './vault';

/** « Tester » the key of Société Contacts (30/12/2026): made up, nothing reaches the provider. */
const VALUE = 'cle-fictive-zz-KXPM';
let test: TestApp;
let worker: MailWorker;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const save = async (name = 'SOCIETE_CONTACTS_API_KEY') => {
  const id = randomUUID();
  await rows('INSERT INTO vault_secrets (id, name, value_cipher) VALUES ($1, $2::secret_name, $3)', [id, name, new Vault(test.config).seal(id, VALUE)]);
  return id;
};
const post = (id: string, then: string, as = 'developer', body?: unknown) =>
  test.call('POST', `/staff/secrets/${id}/${then}`, { as, body, headers: { 'idempotency-key': randomUUID() } });
const tested = async () => secretsData.parse((await test.call('GET', '/staff/secrets', { as: 'director' })).body).items[0]?.test;

beforeAll(async () => {
  test = await startApp();
  worker = startMailWorker(test, {});
});
beforeEach(async () => void (await rows('DELETE FROM vault_secrets')));
afterAll(async () => {
  await worker.stop();
  await test.stop();
});

describe('the test of a key', () => {
  it('is asked, answered by the worker, traced, and shows nothing of the key', async () => {
    const id = await save();
    expect(await tested()).toBeNull();
    expect((await post(id, 'test')).status).toBe(204);
    expect(await tested()).toMatchObject({ outcome: 'RUNNING' });
    await worker.run();
    expect(await tested()).toMatchObject({ outcome: 'ACCEPTED' });
    expect(await rows('SELECT action FROM audit_log WHERE entity_id = $1', [id])).toEqual([{ action: 'SECRET_TESTED' }]);
    const everywhere = JSON.stringify([await rows('SELECT * FROM audit_log'), await rows('SELECT * FROM outbox')]) + test.logs.join('');
    expect(everywhere).not.toContain(VALUE);
  });

  it('is forgotten when the key is renewed, and says so when nobody answered', async () => {
    const id = await save();
    await post(id, 'test');
    await rows("UPDATE vault_secrets SET test_asked_at = now() - interval '3 minutes'");
    expect(await tested()).toMatchObject({ outcome: 'UNKNOWN' });
    expect((await post(id, 'rotate', 'director', { value: 'autre-cle-fictive' })).status).toBe(204);
    expect(await tested()).toBeNull();
    // The test asked for the previous value leaves nothing on the new one.
    await worker.run();
    expect(await tested()).toBeNull();
  });

  it('is for that key alone, while it is valid', async () => {
    expect((await post(await save('RESEND_API_KEY'), 'test')).status).toBe(404);
    const id = await save();
    await rows("UPDATE vault_secrets SET status = 'REVOKE_PENDING' WHERE id = $1", [id]);
    expect((await post(id, 'test')).status).toBe(409);
    expect((await post(id, 'test', 'officerA')).status).toBe(403);
  });
});

describe('what Société Contacts answers', () => {
  const asked: string[] = [];
  const client = (status: number, body: unknown = {}) => {
    const http: ContactsFetch = (url) => {
      asked.push(url);
      return Promise.resolve({ status, json: () => Promise.resolve(body) });
    };
    return new SocieteContactsClient(http, 0);
  };
  const usage = (read: number | null, scraping: number | null = 100) => ({
    result: 'success',
    data: { read: { used: 10, max: read }, scraping: { used: 10, max: scraping } },
  });
  it.each<[SecretTestOutcome, number, unknown]>([
    ['ACCEPTED', 200, usage(1000)],
    ['ACCEPTED', 200, { result: 'success', data: 'autre forme' }],
    ['QUOTA', 200, usage(10)],
    ['QUOTA', 200, usage(1000, 10)],
    ['SUBSCRIPTION', 200, usage(null)],
    ['REFUSED', 401, { result: 'error', message: 'invalid key' }],
    ['SUBSCRIPTION', 403, {}],
    ['QUOTA', 400, { result: 'error', message: 'Quota exceeded' }],
    ['UNKNOWN', 400, { result: 'error', message: 'missing key' }],
    ['UNKNOWN', 404, {}],
    ['UNKNOWN', 429, {}],
    ['UNKNOWN', 500, {}],
  ])('is %s for a %i', async (outcome, status, body) => {
    expect(await client(status, body).keyState(VALUE)).toBe(outcome);
    // The reading of the quotas alone: never a search, which would be counted.
    expect(asked.at(-1)).toBe(`https://api.societe-contacts.com/api/v2/usage?key=${VALUE}`);
  });

  it('never writes the address, that holds the key, in the journal of the server', async () => {
    const id = await save();
    await post(id, 'test');
    const said: unknown[] = [];
    const logger = { warn: (...all: unknown[]) => said.push(all) } as unknown as AppLogger;
    const directory = { keyState: () => Promise.reject(new Error(`https://exemple.test/?key=${VALUE}`)) };
    const job: JobDefinition = secretTestJobs({ directory, vault: new Vault(test.config), logger })['secret-test']!;
    await job.run({
      taskId: randomUUID(),
      payload: { secret: id },
      asAuthor: worker.asWorker,
      authorize: () => Promise.resolve(worker.asWorker),
    });
    expect(said).toHaveLength(1);
    expect(JSON.stringify(said)).not.toContain(VALUE);
    expect(await tested()).toMatchObject({ outcome: 'UNKNOWN' });
    await worker.run();
  });
});
