import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runServer } from './server';

let folder = '';
afterEach(() => folder && rmSync(folder, { recursive: true, force: true }));

async function run(argv: string[], more: Record<string, string> = {}, dns?: Parameters<typeof runServer>[3]) {
  folder ||= mkdtempSync(join(tmpdir(), 'enrichment-server-'));
  const env = {
    ENRICHMENT_HASH_KEY: 'test-only-hash-key-0123456789abcdef',
    ENRICHMENT_DATABASE: join(folder, 'e.sqlite'),
    ENRICHMENT_BACKUP_DIR: folder,
    ...more,
  };
  const lines: string[] = [];
  const write = (line: string) => void lines.push(line);
  return { code: await runServer(argv, { out: write, err: write }, env, dns), lines };
}

describe('enrichment backup', () => {
  it('writes, lists and restores', async () => {
    expect((await run(['backup', 'create'])).code).toBe(0);
    const { lines } = await run(['backup', 'list']);
    expect(lines).toHaveLength(1);
    expect(await run(['backup', 'restore', lines[0]!])).toMatchObject({ code: 0, lines: [expect.stringContaining('0 clés, 0 oppositions')] });
    expect((await run(['backup', 'restore', 'absent'])).code).toBe(1);
    expect((await run(['backup', 'create'], { ENRICHMENT_BACKUP_DIR: '' })).code).toBe(1);
    expect((await run(['backup', 'other'])).code).toBeNull();
  });
});

describe('enrichment smtp check', () => {
  it('says what is wrong before the probe is switched on', async () => {
    const env = { ENRICHMENT_SMTP_HELO_HOSTNAME: 'verif.exemple.fr', ENRICHMENT_SMTP_MAIL_FROM: 'v@verif.exemple.fr', ENRICHMENT_SMTP_ADDRESS: '192.0.2.10' };
    const dns = {
      resolve4: async () => ['192.0.2.10'],
      reverse: async () => ['verif.exemple.fr'],
      resolveTxt: async () => [['v=spf1 ip4:192.0.2.10 -all']],
      resolveMx: async () => [{ exchange: 'mx.exemple.net', priority: 1 }],
    };
    expect((await run(['smtp', 'check'], env, dns)).code).toBe(0);
    expect(await run(['smtp', 'check'], env, { ...dns, reverse: async () => [] })).toMatchObject({ code: 1, lines: [expect.stringContaining('PTR')] });
  });
});
