import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { describe, expect, it } from 'vitest';
import { readConfig } from './config';

describe('the example of the file of values', () => {
  it('is accepted as it is once the key is written, the empty lines keeping their defaults', () => {
    const env = parseEnv(readFileSync(new URL('../../env.example', import.meta.url), 'utf8')) as Record<string, string>;
    expect(() => readConfig(env)).toThrow('ENRICHMENT_HASH_KEY');
    const config = readConfig({ ...env, ENRICHMENT_HASH_KEY: 'test-only-hash-key-0123456789abcdef' });
    expect(config).toMatchObject({ ENRICHMENT_SMTP_CHECK: false, ENRICHMENT_DOCS: false, ENRICHMENT_BACKUP_DIR: '', allowed: null, trusted: null });
  });
});
