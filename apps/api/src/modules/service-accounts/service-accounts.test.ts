import { issuedServiceToken, serviceAccountsData, serviceWhoami } from '@legarec/contracts';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startApp, type TestApp } from '../../../test/app';
import { Browser, emailOf, givePassword } from '../../../test/browser';
import { SERVICE_FAILURES } from '../auth/service-tokens';

let test: TestApp;
let director: Browser;
const rows = async <T extends object = Record<string, unknown>>(sql: string, values: unknown[] = []) => (await test.database.admin.query<T>(sql, values)).rows;
const network = () => `10.${randomBytes(3).join('.')}`;
/** n8n: a token, from its own network. */
const asService = (token: string | undefined, ip = network(), path = '/service/whoami') =>
  test.call('GET', path, { headers: { 'x-forwarded-for': ip, ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) } });
const create = async (name = `n8n ${randomUUID().slice(0, 8)}`) => {
  const answer = await director.post('/service-accounts', { name, scopes: ['STATUS'] });
  expect(answer.status).toBe(200);
  return { name, token: issuedServiceToken.parse(answer.body).token };
};
const list = async () => serviceAccountsData.parse((await director.get('/service-accounts')).body).items;
const actions = async (id: string) =>
  (await rows<{ action: string }>('SELECT action FROM audit_log WHERE entity_id = $1 ORDER BY occurred_at, ctid', [id])).map((row) => row.action);

beforeAll(async () => {
  test = await startApp([], { sessions: true });
  await givePassword(test, test.s.director);
  director = new Browser(test);
  await director.login(await emailOf(test, test.s.director));
});
afterAll(() => test.stop());

describe('a service account', () => {
  it('is shown its token once, kept as a keyed digest only, and opens /service with it', async () => {
    const { name, token } = await create();
    expect(token).toMatch(/^lgs_[\w-]{43}$/u);
    const whoami = await asService(token);
    expect(whoami.status).toBe(200);
    const item = (await list()).find((entry) => entry.name === name)!;
    expect(serviceWhoami.parse(whoami.body)).toEqual({ id: item.id, name, scopes: ['STATUS'] });
    expect(item).toMatchObject({ scopes: ['STATUS'], createdBy: 'Dora Test', used: 'à l’instant' });
    const everywhere = JSON.stringify([
      await rows("SELECT id, name, encode(token_hash, 'hex') AS digest FROM service_accounts"),
      await rows('SELECT * FROM audit_log'),
      await rows('SELECT * FROM outbox'),
      await rows("SELECT encode(result, 'escape') FROM idempotency_keys"),
      await director.get('/service-accounts'),
    ]);
    expect(everywhere + test.logs.join('')).not.toContain(token);
    expect(everywhere).not.toContain(token.slice(4));
    expect(await actions(item.id)).toEqual(['SERVICE_ACCOUNT_CREATED']);
  });

  it('is never shown twice: the same request again is refused', async () => {
    const key = randomUUID();
    const body = { name: `n8n ${randomUUID().slice(0, 8)}`, scopes: ['STATUS'] };
    expect((await director.post('/service-accounts', body, { 'idempotency-key': key })).status).toBe(200);
    expect(await director.post('/service-accounts', body, { 'idempotency-key': key })).toMatchObject({ status: 409, body: { code: 'ALREADY_DONE' } });
  });

  it('keeps its name to itself while it is live, and only the scopes of the list', async () => {
    const { name } = await create();
    expect(await director.post('/service-accounts', { name, scopes: ['STATUS'] })).toMatchObject({ status: 409, body: { code: 'NAME_TAKEN' } });
    for (const body of [
      { name: 'x', scopes: [] },
      { name: 'x', scopes: ['CASES'] },
      { name: 'x', scopes: ['STATUS', 'STATUS'] },
      { name: '', scopes: ['STATUS'] },
      { name: 'x'.repeat(61), scopes: ['STATUS'] },
      { name: 'a\u0000b', scopes: ['STATUS'] },
    ])
      expect((await director.post('/service-accounts', body)).status, JSON.stringify(body)).toBe(422);
  });

  it('answers nobody without its own live token, nor with a cookie', async () => {
    const { token } = await create();
    for (const wrong of [undefined, '', token.slice(4), `lgs_${randomBytes(32).toString('base64url')}`, `${token}x`])
      expect(await asService(wrong), String(wrong)).toMatchObject({ status: 401, body: { code: 'UNAUTHORIZED' } });
    const cookie = await test.call('GET', '/service/whoami', { headers: { cookie: `__Host-staff=${director.token}`, 'x-forwarded-for': network() } });
    expect(cookie.status).toBe(401);
    // Another prefix, another portal: the token opens nothing there.
    expect((await test.call('GET', '/staff/service-accounts', { headers: { authorization: `Bearer ${token}` } })).status).toBe(401);
  });

  it('stops its former token as soon as it is renewed', async () => {
    const { name, token } = await create();
    const { id } = (await list()).find((entry) => entry.name === name)!;
    const renewed = await director.post(`/service-accounts/${id}/renew`);
    expect(renewed.status).toBe(200);
    const next = issuedServiceToken.parse(renewed.body).token;
    expect(next).not.toBe(token);
    expect((await asService(token)).status).toBe(401);
    expect((await asService(next)).status).toBe(200);
    expect(await actions(id)).toEqual(['SERVICE_ACCOUNT_CREATED', 'SERVICE_ACCOUNT_RENEWED']);
  });

  it('is revoked at once: its token stops, its digest is erased, it leaves the list', async () => {
    const { name, token } = await create();
    const { id } = (await list()).find((entry) => entry.name === name)!;
    expect((await director.post(`/service-accounts/${id}/revoke`)).status).toBe(204);
    expect((await asService(token)).status).toBe(401);
    expect(await rows('SELECT token_hash, revoked_by FROM service_accounts WHERE id = $1', [id])).toEqual([{ token_hash: null, revoked_by: test.s.director }]);
    expect((await list()).map((entry) => entry.id)).not.toContain(id);
    expect((await director.post(`/service-accounts/${id}/revoke`)).status).toBe(404);
    expect((await director.post(`/service-accounts/${id}/renew`)).status).toBe(404);
    // Its name is free again.
    expect((await director.post('/service-accounts', { name, scopes: ['STATUS'] })).status).toBe(200);
    expect(await actions(id)).toEqual(['SERVICE_ACCOUNT_CREATED', 'SERVICE_ACCOUNT_REVOKED']);
  });

  it('is refused for a while to a network that tries tokens', async () => {
    const { token } = await create();
    const ip = network();
    for (let tried = 0; tried < SERVICE_FAILURES.max; tried += 1)
      expect((await asService(`lgs_${randomBytes(32).toString('base64url')}`, ip)).status).toBe(401);
    expect(await asService(undefined, ip)).toMatchObject({ status: 429, body: { code: 'TOO_MANY' } });
    // Another network is not concerned.
    expect((await asService(token)).status).toBe(200);
  });
});
