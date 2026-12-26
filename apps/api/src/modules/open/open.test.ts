import { API_KEYS_MAX, apiKeysData, issuedApiKey, openAccount, openCase, openCases, openCreditor, openCreditors, openFiguresOfDay } from '@legarec/contracts';
import type { OpenAPIObject } from '@nestjs/swagger';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, emailOf, givePassword } from '../../../test/browser';
import { OPEN_FAILURES } from '../auth/api-keys';
import { EXAMPLES } from './docs-examples';
import { DOCS_POLICY } from './docs-page';

let test: TestApp;
let director: Browser;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const network = () => `10.${randomBytes(3).join('.')}`;
const read = (key: string | undefined, path = '/open/account', ip = network(), headers: Record<string, string> = {}) =>
  test.call('GET', path, { headers: { 'x-forwarded-for': ip, ...(key === undefined ? {} : { authorization: `Bearer ${key}` }), ...headers } });
const search = (key: string, body: object) =>
  test.call('POST', '/open/cases/search', { headers: { 'x-forwarded-for': network(), authorization: `Bearer ${key}` }, body });
const clear = () => rows('UPDATE api_keys SET token_hash = NULL, revoked_at = now(), revoked_by = created_by WHERE revoked_at IS NULL');
const create = async (name = `Outil ${randomUUID().slice(0, 8)}`) => {
  const answer = await director.post('/api-keys', { name, days: '90' });
  expect(answer.status).toBe(200);
  const { key } = issuedApiKey.parse(answer.body);
  const [row] = await rows<{ id: string }>('SELECT id FROM api_keys WHERE name = $1 AND revoked_at IS NULL', [name]);
  return { name, key, id: row!.id };
};

/** Whatever is not JSON comes back as bytes. */
const textOf = (body: unknown) => Buffer.from(body as Uint8Array).toString('utf8');

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  await givePassword(test, test.s.director);
  director = new Browser(test);
  await director.login(await emailOf(test, test.s.director));
});
afterAll(() => test.stop());

describe('an API key', () => {
  it('is shown once, kept as a keyed digest only, and says who it is', async () => {
    const { name, key, id } = await create();
    expect(key).toMatch(/^lga_[\w-]{43}$/u);
    expect(openAccount.parse((await read(key)).body)).toMatchObject({ key: name, owner: 'Dora TEST' });
    const listed = await director.get('/api-keys');
    expect(apiKeysData.parse(listed.body)).toMatchObject({ docsUrl: 'https://api.legarec.fr/docs' });
    expect(apiKeysData.parse(listed.body).items.find((item) => item.id === id)).toMatchObject({ name, createdBy: 'Dora Test', used: 'à l’instant' });
    const everywhere = JSON.stringify([
      await rows("SELECT name, encode(token_hash, 'hex') AS digest FROM api_keys"),
      await rows('SELECT * FROM audit_log'),
      await rows('SELECT * FROM outbox'),
      await rows("SELECT encode(result, 'escape') FROM idempotency_keys"),
      listed,
    ]);
    expect(everywhere + test.logs.join('')).not.toContain(key.slice(4));
  });

  it('answers nobody without its own live key, nor with a cookie, and opens nothing else', async () => {
    const { key } = await create();
    for (const wrong of [undefined, '', key.slice(4), `lga_${randomBytes(32).toString('base64url')}`, `${key}x`])
      expect(await read(wrong), String(wrong)).toMatchObject({ status: 401, body: { code: 'UNAUTHORIZED' } });
    expect((await read(undefined, '/open/account', network(), { cookie: `__Host-staff=${director.token}` })).status).toBe(401);
    for (const path of ['/staff/api-keys', '/staff/creditors', '/service/whoami', '/partner/portal/requests'])
      expect((await read(key, path)).status, path).toBe(401);
  });

  it('is refused to a page of a browser, even one of ours', async () => {
    const { key } = await create();
    for (const origin of ['https://exemple.fr', 'http://localhost:5173'])
      expect((await read(key, '/open/account', network(), { origin })).status, origin).toBe(403);
  });

  it('stops at once when it is revoked, when it expires, and with the account or the role of whoever made it', async () => {
    const { key, id } = await create();
    await rows("UPDATE api_keys SET created_at = now() - interval '91 days', expires_at = now() - interval '1 day' WHERE id = $1", [id]);
    expect((await read(key)).status).toBe(401);
    await rows("UPDATE api_keys SET expires_at = now() + interval '1 day' WHERE id = $1", [id]);
    expect((await read(key)).status).toBe(200);
    // The key of a member of the team who is no longer a Director nor a Developer.
    await rows('UPDATE api_keys SET created_by = $2 WHERE id = $1', [id, test.s.officerA]);
    expect((await read(key)).status).toBe(401);
    await rows('UPDATE api_keys SET created_by = $2 WHERE id = $1', [id, test.s.director]);
    expect((await director.post(`/api-keys/${id}/revoke`)).status).toBe(204);
    expect((await read(key)).status).toBe(401);
    expect((await director.post(`/api-keys/${id}/revoke`)).status).toBe(404);
    expect(
      (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, ctid', [id])).map(({ action }) => action),
    ).toEqual(['API_KEY_CREATED', 'API_KEY_REVOKED']);
  });

  it('keeps its name to itself, and no more than ten live at once', async () => {
    await clear();
    const { name } = await create();
    expect(await director.post('/api-keys', { name, days: '90' })).toMatchObject({ status: 409, body: { code: 'NAME_TAKEN' } });
    for (let made = 1; made < API_KEYS_MAX; made += 1) await create();
    expect(await director.post('/api-keys', { name: 'Une de trop', days: '90' })).toMatchObject({ status: 409, body: { code: 'TOO_MANY_KEYS' } });
    await clear();
  });

  it('is refused for a while to a network that tries keys', async () => {
    const ip = network();
    for (let tried = 0; tried < OPEN_FAILURES.max; tried += 1) expect((await read('lga_faux', '/open/account', ip)).status).toBe(401);
    expect((await read('lga_faux', '/open/account', ip)).status).toBe(429);
  });
});

describe('what a key reads', () => {
  it('is the cases, the creditors and the figures, each reading of a case in the audit', async () => {
    const { key } = await create();
    const found = openCases.parse((await search(key, { query: '' })).body);
    expect(found.total).toBeGreaterThan(0);
    expect(found.items).toHaveLength(Math.min(found.total, 50));
    expect(openCases.parse((await search(key, { query: '', page: 999 })).body).items).toEqual([]);
    const answer = await read(key, `/open/cases/${test.s.cases.ofA}`);
    const one = openCase.parse(answer.body);
    expect(one).toEqual(answer.body);
    expect(found.items.map(({ id }) => id)).toContain(one.id);
    expect(await rows("SELECT 1 FROM audit_log WHERE action = 'API_KEY_CASE_READ' AND entity_id = $1", [one.id])).toHaveLength(1);
    const creditors = openCreditors.parse((await read(key, '/open/creditors')).body);
    expect(
      openCases.parse((await search(key, { query: '', creditorId: test.s.creditorA })).body).items.every((item) => item.creditorId === test.s.creditorA),
    ).toBe(true);
    const creditor = await read(key, `/open/creditors/${test.s.creditorA}`);
    expect(openCreditor.parse(creditor.body)).toEqual(creditor.body);
    expect(creditors.items.map(({ id }) => id)).toContain(test.s.creditorA);
    openFiguresOfDay.parse((await read(key, '/open/figures')).body);
    expect((await read(key, `/open/cases/${randomUUID()}`)).status).toBe(404);
  });

  it('never holds an access code, a bank account, a phone number, an e-mail address nor a note', async () => {
    const { key } = await create();
    const names = JSON.stringify([
      (await read(key, `/open/cases/${test.s.cases.ofA}`)).body,
      (await search(key, { query: '' })).body,
      (await read(key, `/open/creditors/${test.s.creditorA}`)).body,
    ]);
    expect(names).not.toMatch(/"[^"]*(?:iban|bic|phone|email|code|note|contact|address)[^"]*":/iu);
  });
});

describe('the documentation', () => {
  it('is public, without a script, and describes the open routes alone', async () => {
    const json = (await test.call('GET', '/docs/openapi.json')).body as OpenAPIObject;
    const routes = Object.entries(json.paths).flatMap(([path, methods]) => Object.keys(methods as object).map((method) => `${method.toUpperCase()} ${path}`));
    expect(routes.sort()).toEqual(Object.keys(EXAMPLES).sort());
    expect(JSON.stringify(json.paths['/open/cases/search']?.post?.requestBody)).toMatch(/query.*creditorId.*page/u);
    expect(JSON.stringify(json)).not.toMatch(/\/staff|\/partner|\/debtor|\/service|x-access/u);
    const page = await test.call('GET', '/docs');
    expect(page).toMatchObject({ status: 200 });
    expect(page.headers.get('content-type')).toContain('text/html');
    expect(page.headers.get('content-security-policy')).toBe(DOCS_POLICY);
    const html = textOf(page.body);
    expect(html).not.toMatch(/<script|undefined|\[object/u);
    for (const route of routes) expect(html).toContain(route.split(' ')[1]);
  });

  it('describes every field, with examples that each route could answer', async () => {
    const schemas: Record<string, z.ZodType> = {
      'GET /open/account': openAccount,
      'POST /open/cases/search': openCases,
      'GET /open/cases/{id}': openCase,
      'GET /open/creditors': openCreditors,
      'GET /open/creditors/{id}': openCreditor,
      'GET /open/figures': openFiguresOfDay,
    };
    for (const [route, { answer }] of Object.entries(EXAMPLES)) expect(schemas[route]!.parse(answer), route).toEqual(answer);
    expect(textOf((await test.call('GET', '/docs')).body)).not.toContain('<td></td>');
  });
});
