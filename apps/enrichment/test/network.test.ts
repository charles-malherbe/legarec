import { connect } from 'node:net';
import { lookup } from 'node:dns/promises';
import { describe, expect, it } from 'vitest';
import { NetworkBlocked } from './setup';

/** The guard of test/setup.ts itself: if it stopped working, every other test could call the world without saying so. */
describe('network in tests', () => {
  it('refuses a fetch, a socket and a DNS lookup outside the loopback', async () => {
    expect(() => fetch('https://recherche-entreprises.api.gouv.fr/search?q=x')).toThrow(NetworkBlocked);
    expect(() => connect({ host: '8.8.8.8', port: 25 })).toThrow(NetworkBlocked);
    expect(() => connect(25, 'gmail-smtp-in.l.google.com')).toThrow(NetworkBlocked);
    expect(() => lookup('exemple.fr')).toThrow(NetworkBlocked);
  });
});
