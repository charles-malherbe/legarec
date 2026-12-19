import { afterEach, describe, expect, it } from 'vitest';
import { RateLimiter } from '../src/auth/rate-limit';
import { startService, type TestService } from './app';

let service: TestService | undefined;
afterEach(async () => {
  await service?.close();
  service = undefined;
});

const json = (token: string | null, body: unknown, method = 'POST') => ({
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});

describe('health', () => {
  it('answers without a key, with as little as possible', async () => {
    service = await startService();
    for (const path of ['/health', '/v1/health']) {
      const response = await fetch(`${service.url}${path}`);
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ status: 'ok' });
    }
  });
});

describe('keys', () => {
  it('refuses a request without a key, with an unknown key, a malformed one or a revoked one (401)', async () => {
    service = await startService();
    const { token } = service.keys.create({ name: 'crm' });
    const body = { type: 'domain', value: 'exemple.fr' };
    expect((await fetch(`${service.url}/v1/optout`, json(null, body))).status).toBe(401);
    expect((await fetch(`${service.url}/v1/optout`, json(`lgr_${'A'.repeat(43)}`, body))).status).toBe(401);
    expect((await fetch(`${service.url}/v1/optout`, json('not-a-key', body))).status).toBe(401);
    expect(
      (await fetch(`${service.url}/v1/optout`, { ...json(token, body), headers: { 'Content-Type': 'application/json', Authorization: `Basic ${token}` } }))
        .status,
    ).toBe(401);
    expect((await fetch(`${service.url}/v1/optout`, json(token, body))).status).toBe(204);
    expect(service.keys.revoke('crm')).toBe(true);
    const refused = await fetch(`${service.url}/v1/optout`, json(token, body));
    expect(refused.status).toBe(401);
    expect(await refused.json()).toEqual({ error: { code: 'UNAUTHORIZED' } });
  });

  it('keeps only a digest of the key', async () => {
    service = await startService();
    const { token } = service.keys.create({ name: 'n8n' });
    const dump = JSON.stringify(service.db.prepare('SELECT * FROM api_keys').all());
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(token.slice(4));
  });

  it('limits each key to its own rate (429 with Retry-After)', async () => {
    let now = 0;
    service = await startService({}, new RateLimiter(() => now));
    const slow = service.keys.create({ name: 'equipe', ratePerMinute: 2 }).token;
    const other = service.keys.create({ name: 'crm', ratePerMinute: 100 }).token;
    const body = { type: 'domain', value: 'exemple.fr' };
    expect((await fetch(`${service.url}/v1/optout`, json(slow, body))).status).toBe(204);
    expect((await fetch(`${service.url}/v1/optout`, json(slow, body))).status).toBe(204);
    const limited = await fetch(`${service.url}/v1/optout`, json(slow, body));
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBe('30');
    expect((await fetch(`${service.url}/v1/optout`, json(other, body))).status).toBe(204);
    now += 30_000;
    expect((await fetch(`${service.url}/v1/optout`, json(slow, body))).status).toBe(204);
  });
});

describe('opt-out routes', () => {
  it('lets any key add, and only an admin key remove', async () => {
    service = await startService();
    const crm = service.keys.create({ name: 'crm' }).token;
    const admin = service.keys.create({ name: 'admin', admin: true }).token;
    const body = { type: 'email', value: 'Marie.Durand@Exemple.fr' };
    expect((await fetch(`${service.url}/v1/optout`, json(crm, body))).status).toBe(204);
    expect(service.optOut.refusesEmail('marie.durand@exemple.fr')).toBe(true);
    const refused = await fetch(`${service.url}/v1/optout`, json(crm, body, 'DELETE'));
    expect(refused.status).toBe(403);
    expect(service.optOut.refusesEmail('marie.durand@exemple.fr')).toBe(true);
    expect((await fetch(`${service.url}/v1/optout`, json(admin, body, 'DELETE'))).status).toBe(204);
    expect(service.optOut.refusesEmail('marie.durand@exemple.fr')).toBe(false);
    expect((await fetch(`${service.url}/v1/optout`, json(admin, body, 'DELETE'))).status).toBe(404);
  });

  it('refuses a value that is not of its type, without quoting it', async () => {
    service = await startService();
    const crm = service.keys.create({ name: 'crm' }).token;
    for (const body of [
      { type: 'email', value: 'pas une adresse' },
      { type: 'siren', value: '12345' },
      { type: 'domain', value: 'localhost' },
      { type: 'telephone', value: '0102030405' },
      { type: 'email' },
    ]) {
      const response = await fetch(`${service.url}/v1/optout`, json(crm, body));
      expect(response.status).toBe(422);
      const text = await response.text();
      expect(text).not.toContain('pas une adresse');
      expect(text).not.toContain('0102030405');
    }
  });
});

describe('network filter', () => {
  it('refuses a caller outside the allowed networks, key or not (403); the health check answers the container alone', async () => {
    service = await startService({ ENRICHMENT_ALLOWED_NETWORKS: '192.0.2.0/24, 2001:db8::/32' });
    const { token } = service.keys.create({ name: 'crm' });
    expect((await fetch(`${service.url}/health`)).status).toBe(200);
    expect((await fetch(`${service.url}/v1/optout`, json(token, { type: 'domain', value: 'exemple.fr' }))).status).toBe(403);
  });

  it('lets an allowed caller in', async () => {
    service = await startService({ ENRICHMENT_ALLOWED_NETWORKS: '127.0.0.1' });
    expect((await fetch(`${service.url}/v1/optout`, json(null, {}))).status).toBe(401);
  });

  it('believes X-Forwarded-For only from a trusted proxy', async () => {
    service = await startService({ ENRICHMENT_ALLOWED_NETWORKS: '192.0.2.10' });
    expect((await fetch(`${service.url}/v1/verify`, { method: 'POST', headers: { 'X-Forwarded-For': '192.0.2.10' } })).status).toBe(403);
    await service.close();
    service = await startService({ ENRICHMENT_ALLOWED_NETWORKS: '192.0.2.10', ENRICHMENT_TRUSTED_PROXIES: '127.0.0.1' });
    expect((await fetch(`${service.url}/health`, { headers: { 'X-Forwarded-For': '192.0.2.10' } })).status).toBe(200);
    expect((await fetch(`${service.url}/health`, { headers: { 'X-Forwarded-For': '198.51.100.7' } })).status).toBe(403);
  });
});

describe('HTTP surface', () => {
  it('sends the security headers and never a CORS header', async () => {
    service = await startService();
    const response = await fetch(`${service.url}/v1/health`, { headers: { Origin: 'https://ailleurs.example' } });
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(response.headers.get('x-powered-by')).toBeNull();
    expect(response.headers.get('access-control-allow-origin')).toBeNull();
    const preflight = await fetch(`${service.url}/v1/optout`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://ailleurs.example', 'Access-Control-Request-Method': 'POST' },
    });
    expect(preflight.headers.get('access-control-allow-origin')).toBeNull();
  });

  it('has no public documentation', async () => {
    service = await startService();
    for (const path of ['/docs', '/openapi.json', '/v1/docs', '/v1/openapi.json']) expect((await fetch(`${service.url}${path}`)).status).toBe(404);
  });

  it('refuses a body too large (413)', async () => {
    service = await startService();
    const { token } = service.keys.create({ name: 'crm' });
    const response = await fetch(`${service.url}/v1/optout`, json(token, { type: 'domain', value: 'x'.repeat(3 * 1024 * 1024) }));
    expect(response.status).toBe(413);
  });
});

describe('logs', () => {
  it('never write an e-mail, a name, a phone number or a domain that was sent, nor a key', async () => {
    service = await startService();
    const { token } = service.keys.create({ name: 'crm' });
    const admin = service.keys.create({ name: 'admin', admin: true }).token;
    const sent = ['jeanne.martin@societe-exemple.fr', 'societe-exemple.fr', 'Jeanne Martin', '+33612345678', '552100554'];
    await fetch(`${service.url}/v1/optout`, json(token, { type: 'email', value: sent[0] }));
    await fetch(`${service.url}/v1/optout`, json(token, { type: 'domain', value: sent[1] }));
    await fetch(`${service.url}/v1/optout`, json(token, { type: 'email', value: `${sent[2]} ${sent[3]}` }));
    await fetch(`${service.url}/v1/optout`, json(admin, { type: 'siren', value: sent[4] }, 'DELETE'));
    await fetch(`${service.url}/v1/optout?email=${encodeURIComponent(sent[0] ?? '')}`, json(token, { type: 'siren', value: sent[4] }));
    await fetch(`${service.url}/v1/inconnu/${encodeURIComponent(sent[0] ?? '')}`);
    const written = service.logs.join('\n');
    expect(service.logs.length).toBeGreaterThanOrEqual(6);
    for (const value of [...sent, token, admin, '%40', 'Martin']) expect(written).not.toContain(value);
    expect(written).toContain('"route":"/v1/optout"');
    expect(written).toContain('"route":"unmatched"');
  });
});
