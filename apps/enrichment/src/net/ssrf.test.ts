import { createServer } from 'node:http';
import { describe, expect, it, vi } from 'vitest';
import { isPublicAddress } from './addresses';
import { BlockedDestination, pinnedLookup, safeFetch, vetUrl, type Hop, type HopAnswer, type Resolve } from './safe-fetch';

const answer = (status: number, headers: Record<string, string> = {}, body = ''): HopAnswer => ({ status, headers, body: Buffer.from(body), truncated: false });
/** A world of names: anything not listed does not resolve. */
const world =
  (names: Record<string, string[]>): Resolve =>
  async (host) => {
    const found = names[host];
    if (!found) throw new Error('ENOTFOUND');
    return found.map((address) => ({ address, family: address.includes(':') ? 6 : 4 }));
  };

describe('isPublicAddress', () => {
  it.each([
    '10.1.2.3',
    '127.0.0.1',
    '0.0.0.0',
    '169.254.169.254',
    '172.16.0.1',
    '192.168.1.1',
    '100.64.0.1',
    '198.18.0.1',
    '224.0.0.1',
    '255.255.255.255',
    '::1',
    '::',
    '::ffff:127.0.0.1',
    '::ffff:7f00:1',
    '::ffff:10.0.0.1',
    'fc00::1',
    'fd12:3456::1',
    'fe80::1',
    'fe80::1%eth0',
    '64:ff9b::a00:1',
    '2002:a00:1::1',
    '2001::1',
    '2001:db8::1',
    'ff02::1',
    'pas-une-adresse',
  ])('refuses %s', (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(['93.184.216.34', '8.8.8.8', '2606:4700::1111', '2a01:4f8::1'])('accepts %s', (address) => expect(isPublicAddress(address)).toBe(true));
});

describe('safeFetch', () => {
  it('refuses a private address given directly, IPv4 or IPv6, before anything leaves', async () => {
    const transport = vi.fn();
    for (const url of [
      'http://127.0.0.1/',
      'http://10.0.0.5/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://[fd00::1]/',
      'http://[::ffff:192.168.0.1]/',
      'http://0x7f000001/',
      'http://2130706433/',
    ])
      await expect(safeFetch(url, { transport, resolve: world({}) })).rejects.toMatchObject({ name: 'BlockedDestination' });
    expect(transport).not.toHaveBeenCalled();
  });

  it('refuses a name that resolves to a private address, even among public ones', async () => {
    const transport = vi.fn();
    const resolve = world({ 'interne.exemple.fr': ['10.0.0.8'], 'piege.exemple.fr': ['93.184.216.34', '127.0.0.1'], 'v6.exemple.fr': ['fc00::2'] });
    for (const host of ['interne.exemple.fr', 'piege.exemple.fr', 'v6.exemple.fr'])
      await expect(safeFetch(`https://${host}/`, { transport, resolve })).rejects.toEqual(new BlockedDestination('private-address'));
    expect(transport).not.toHaveBeenCalled();
  });

  it('refuses another scheme, credentials in the URL, or another port', async () => {
    const transport = vi.fn();
    const resolve = world({ 'exemple.fr': ['93.184.216.34'] });
    await expect(safeFetch('file:///etc/passwd', { transport, resolve })).rejects.toEqual(new BlockedDestination('scheme'));
    await expect(safeFetch('ftp://exemple.fr/', { transport, resolve })).rejects.toEqual(new BlockedDestination('scheme'));
    await expect(safeFetch('https://user:pass@exemple.fr/', { transport, resolve })).rejects.toEqual(new BlockedDestination('credentials'));
    await expect(safeFetch('http://exemple.fr:6379/', { transport, resolve })).rejects.toEqual(new BlockedDestination('port'));
    expect(transport).not.toHaveBeenCalled();
  });

  it('connects to the address it vetted, never to the name again', async () => {
    const hops: Hop[] = [];
    const resolve = world({ 'exemple.fr': ['93.184.216.34', '2606:2800::1'] });
    await safeFetch('https://exemple.fr/contact', { resolve, transport: async (hop) => (hops.push(hop), answer(200, {}, 'ok')) });
    expect(hops[0]?.address).toEqual({ address: '93.184.216.34', family: 4 });
    expect(hops[0]?.url.hostname).toBe('exemple.fr');
  });

  it('refuses a redirect to a private address, by IP or by name', async () => {
    const resolve = world({ 'exemple.fr': ['93.184.216.34'], 'rebond.exemple.fr': ['192.168.0.10'] });
    for (const location of ['http://127.0.0.1:80/', 'http://rebond.exemple.fr/', 'http://[::1]/', 'http://169.254.169.254/']) {
      const hops: string[] = [];
      const transport = async (hop: Hop) => (hops.push(hop.address.address), answer(302, { location }));
      await expect(safeFetch('https://exemple.fr/', { resolve, transport })).rejects.toMatchObject({ name: 'BlockedDestination' });
      expect(hops).toEqual(['93.184.216.34']);
    }
  });

  it('follows public redirects up to a limit', async () => {
    const resolve = world({ 'exemple.fr': ['93.184.216.34'], 'www.exemple.fr': ['93.184.216.35'] });
    const ok = await safeFetch('http://exemple.fr/', {
      resolve,
      transport: async (hop) => (hop.url.hostname === 'exemple.fr' ? answer(301, { location: 'https://www.exemple.fr/accueil' }) : answer(200, {}, 'accueil')),
    });
    expect(ok.url.href).toBe('https://www.exemple.fr/accueil');
    expect(ok.body.toString()).toBe('accueil');
    await expect(safeFetch('http://exemple.fr/', { resolve, maxRedirects: 3, transport: async () => answer(302, { location: '/encore' }) })).rejects.toEqual(
      new BlockedDestination('too-many-redirects'),
    );
  });

  it('never follows a redirect when asked not to (webhooks)', async () => {
    const resolve = world({ 'hooks.exemple.fr': ['93.184.216.34'] });
    const result = await safeFetch('https://hooks.exemple.fr/n8n', {
      resolve,
      method: 'POST',
      body: '{}',
      maxRedirects: 0,
      transport: async () => answer(307, { location: 'http://10.0.0.1/' }),
    });
    expect(result.status).toBe(307);
  });

  it('refuses a body larger than allowed, or cuts it when asked', async () => {
    const resolve = world({ 'exemple.fr': ['93.184.216.34'] });
    const transport = async (hop: Hop) => ({ ...answer(200, {}, 'x'.repeat(hop.maxBytes)), truncated: true });
    await expect(safeFetch('https://exemple.fr/', { resolve, transport, maxBytes: 10 })).rejects.toMatchObject({ name: 'ResponseTooLarge' });
    expect((await safeFetch('https://exemple.fr/', { resolve, transport, maxBytes: 10, truncate: true })).body.length).toBe(10);
  });

  it('with the real transport, a private server is never reached', async () => {
    let reached = 0;
    const server = createServer((_request, response) => response.end('secret'));
    server.on('connection', () => (reached += 1));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    try {
      await expect(safeFetch(`http://127.0.0.1:${port}/`, { ports: [port] })).rejects.toEqual(new BlockedDestination('private-address'));
      await expect(safeFetch(`http://localhost:${port}/`, { ports: [port], resolve: world({ localhost: ['127.0.0.1'] }) })).rejects.toEqual(
        new BlockedDestination('private-address'),
      );
      expect(reached).toBe(0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  it('the pinned lookup refuses a private address whatever the caller asked', () => {
    const callback = vi.fn();
    pinnedLookup({ address: '10.0.0.1', family: 4 })('exemple.fr', {}, callback);
    expect(callback.mock.calls[0]?.[0]).toBeInstanceOf(BlockedDestination);
  });

  it('a webhook URL is vetted the same way', async () => {
    await expect(vetUrl(new URL('https://192.168.1.20/hook'))).rejects.toEqual(new BlockedDestination('private-address'));
    await expect(vetUrl(new URL('https://n8n.interne/hook'), { resolve: world({ 'n8n.interne': ['172.18.0.5'] }) })).rejects.toEqual(
      new BlockedDestination('private-address'),
    );
    await expect(vetUrl(new URL('https://hooks.exemple.fr/x'), { resolve: world({ 'hooks.exemple.fr': ['93.184.216.34'] }) })).resolves.toEqual({
      address: '93.184.216.34',
      family: 4,
    });
  });
});
