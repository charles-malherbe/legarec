import { describe, expect, it } from 'vitest';
import { readConfig } from '../config/config';
import { identityFaults, type IdentityDns } from './identity';

const who = { helo: 'verif.exemple.fr', mailFrom: 'verification@verif.exemple.fr', address: '192.0.2.10' };
const right: IdentityDns = {
  resolve4: async () => ['192.0.2.10'],
  reverse: async () => ['verif.exemple.fr.'],
  resolveTxt: async () => [['autre=1'], ['v=spf1 ip4:192.0.2.10 ', '-all']],
  resolveMx: async () => [{ exchange: 'mx.exemple.net', priority: 1 }],
};
const faults = (dns: Partial<IdentityDns>, other: Partial<typeof who> = {}) => identityFaults({ ...who, ...other }, { ...right, ...dns });
const absent = async () => {
  throw Object.assign(new Error('absent'), { code: 'ENOTFOUND' });
};

describe('how we introduce ourselves to the mail servers', () => {
  it('is right when the name, the address, the reverse, the SPF and the return path agree', async () => {
    expect(await faults({})).toEqual([]);
    expect(await faults({ resolveTxt: async () => [['v=spf1 a -all']] })).toEqual([]);
    expect(await faults({ resolveTxt: async () => [['v=spf1 ip4:192.0.2.0/24 -all']] })).toEqual([]);
  });
  it.each([
    [{ resolve4: async () => ['192.0.2.11'] }, 'address'],
    [{ resolve4: async () => ['192.0.2.10', '192.0.2.11'] }, 'address'],
    [{ resolve4: absent }, 'address'],
    [{ reverse: async () => ['vps-1.exemple.net'] }, 'reverse'],
    [{ reverse: absent }, 'reverse'],
    [{ resolveTxt: async () => [['v=spf1 ip4:192.0.2.11 -all']] }, 'spf'],
    [{ resolveTxt: async () => [['v=spf1 -ip4:192.0.2.10 -all']] }, 'spf'],
    [{ resolveTxt: async () => [['v=spf1 ip4:192.0.2.10'], ['v=spf1 a']] }, 'spf'],
    [{ resolveTxt: absent }, 'spf'],
    [{ resolveMx: absent }, 'return-path'],
  ] as [Partial<IdentityDns>, string][])('is wrong otherwise (%#: %s)', async (dns, fault) => expect(await faults(dns)).toEqual([fault]));
  it('never borrows the domain the firm writes from', async () => {
    expect(await faults({}, { mailFrom: 'contact@legarec.fr' })).toContain('main-domain');
  });
  it('asks for its name and its address before the probe may be wanted', () => {
    const env = { ENRICHMENT_HASH_KEY: 'test-only-hash-key-0123456789abcdef', ENRICHMENT_SMTP_CHECK: 'true' };
    expect(() => readConfig(env)).toThrow('ENRICHMENT_SMTP_HELO_HOSTNAME');
    expect(() => readConfig({ ...env, ENRICHMENT_SMTP_HELO_HOSTNAME: 'verif.exemple.fr' })).toThrow('ENRICHMENT_SMTP_ADDRESS');
    expect(() => readConfig({ ...env, ENRICHMENT_SMTP_HELO_HOSTNAME: 'verif.exemple.fr', ENRICHMENT_SMTP_ADDRESS: '192.0.2.10' })).not.toThrow();
  });
});
