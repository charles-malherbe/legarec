import { describe, expect, it } from 'vitest';
import { ConfigError, readConfig } from './config';

const KEY = 'test-only-hash-key-0123456789abcdef';

describe('readConfig', () => {
  it('has safe defaults', () => {
    const config = readConfig({ ENRICHMENT_HASH_KEY: KEY });
    expect(config.ENRICHMENT_PORT).toBe(3100);
    expect(config.ENRICHMENT_DOCS).toBe(false);
    expect(config.allowed).toBeNull();
    expect(config.ENRICHMENT_JOBS_RETENTION_DAYS).toBe(30);
  });

  it('names the wrong variables, never their values', () => {
    try {
      readConfig({ ENRICHMENT_HASH_KEY: 'court-secret', ENRICHMENT_ALLOWED_NETWORKS: '10.0.0.0/99', ENRICHMENT_PORT: 'x' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).variables.sort()).toEqual(['ENRICHMENT_ALLOWED_NETWORKS', 'ENRICHMENT_HASH_KEY', 'ENRICHMENT_PORT']);
      expect((error as Error).message).not.toContain('court-secret');
    }
  });

  it('reads the allowed networks, IPv4 and IPv6', () => {
    const { allowed } = readConfig({ ENRICHMENT_HASH_KEY: KEY, ENRICHMENT_ALLOWED_NETWORKS: '192.0.2.10, 198.51.100.0/24 2001:db8::/32' });
    expect(allowed?.check('192.0.2.10', 'ipv4')).toBe(true);
    expect(allowed?.check('198.51.100.77', 'ipv4')).toBe(true);
    expect(allowed?.check('2001:db8::5', 'ipv6')).toBe(true);
    expect(allowed?.check('203.0.113.1', 'ipv4')).toBe(false);
  });
});
