import { afterEach, describe, expect, it } from 'vitest';
import { startService, type TestService } from './app';

let service: TestService | null = null;
afterEach(async () => {
  await service?.close();
  service = null;
});

const NX = {
  resolveMx: async (domain: string) =>
    domain === 'gmail.com' ? [{ exchange: 'mx.gmail.test', priority: 1 }] : Promise.reject(Object.assign(new Error('nx'), { code: 'ENOTFOUND' })),
  resolve4: async () => [],
  resolve6: async () => [],
};

async function start(env: Record<string, string> = {}) {
  service = await startService(env, undefined, [], { dns: NX });
  const { token } = service.keys.create({ name: 'crm' });
  const post = (path: string, body: unknown, headers: Record<string, string> = { 'x-api-key': token }) =>
    fetch(`${service!.url}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  return { token, post };
}

describe('POST /v1/verify', () => {
  it('refuses a request without a key, or with a wrong one (401)', async () => {
    const { post } = await start();
    expect((await post('/v1/verify', { email: 'jean@exemple.fr' }, {})).status).toBe(401);
    expect((await post('/v1/verify', { email: 'jean@exemple.fr' }, { 'x-api-key': 'lgr_wrong' })).status).toBe(401);
  });

  it('answers with the key in X-API-Key or as a bearer', async () => {
    const { post, token } = await start();
    const first = await post('/v1/verify', { email: 'jean@nulle-part.fr' });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ email: 'jean@nulle-part.fr', status: 'undeliverable', score: 0, checks: { domain_exists: false } });
    expect((await post('/v1/verify', { email: 'x' }, { authorization: `Bearer ${token}` })).status).toBe(200);
  });

  it('takes no address in the URL', async () => {
    const { token } = await start();
    expect((await fetch(`${service!.url}/v1/verify?email=jean@exemple.fr`, { headers: { 'x-api-key': token } })).status).toBe(404);
  });

  it('checks a batch, with the count of each status, up to the limit', async () => {
    const { post } = await start({ ENRICHMENT_VERIFY_MAX_BATCH: '3' });
    const response = await post('/v1/verify/batch', { emails: ['jean@nulle-part.fr', 'pas-une-adresse', 'paul@nulle-part.fr'], smtp: false });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { count: number; summary: Record<string, number>; results: { email: string }[] };
    expect(body.count).toBe(3);
    expect(body.summary).toEqual({ undeliverable: 3 });
    expect(body.results.map((result) => result.email)).toEqual(['jean@nulle-part.fr', 'pas-une-adresse', 'paul@nulle-part.fr']);
    expect((await post('/v1/verify/batch', { emails: ['a@b.fr', 'c@d.fr', 'e@f.fr', 'g@h.fr'] })).status).toBe(422);
    // Nothing of what was asked reaches the log.
    expect(service!.logs.join('')).not.toMatch(/nulle-part|jean|paul/u);
  });
});
