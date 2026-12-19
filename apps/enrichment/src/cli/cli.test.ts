import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readConfig } from '../config/config';
import { runCli } from './run';

let folder = '';
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function cli() {
  folder = mkdtempSync(join(tmpdir(), 'enrichment-cli-'));
  const config = readConfig({ ENRICHMENT_HASH_KEY: 'test-only-hash-key-0123456789abcdef', ENRICHMENT_DATABASE: join(folder, 'e.sqlite') });
  return (...argv: string[]) => {
    const out: string[] = [];
    const err: string[] = [];
    const code = runCli(argv, config, { out: (line) => out.push(line), err: (line) => err.push(line) });
    return { code, out, err };
  };
}

describe('enrichment keys', () => {
  it('creates a key shown once, lists it without its token, revokes it', () => {
    const run = cli();
    const created = run('keys', 'create', '--name', 'n8n', '--rate', '120', '--webhook', 'https://n8n.legarec.fr/webhook/abc');
    expect(created.code).toBe(0);
    const token = created.out.at(-1) ?? '';
    expect(token).toMatch(/^lgr_[A-Za-z0-9_-]{43}$/u);
    const listed = run('keys', 'list');
    expect(listed.out.join('\n')).toContain('n8n');
    expect(listed.out.join('\n')).toContain('https://n8n.legarec.fr');
    expect(listed.out.join('\n')).toContain('120/min');
    expect(listed.out.join('\n')).not.toContain(token);
    expect(run('keys', 'create', '--name', 'n8n').code).toBe(1);
    expect(run('keys', 'revoke', 'n8n').code).toBe(0);
    expect(run('keys', 'list').out).toEqual(['Aucune clé active.']);
    expect(run('keys', 'revoke', 'n8n').code).toBe(1);
  });

  it('creates an admin key, and refuses a webhook that is not https', () => {
    const run = cli();
    expect(run('keys', 'create', '--name', 'admin', '--admin').out[0]).toContain('administratrice');
    expect(run('keys', 'create', '--name', 'x', '--webhook', 'http://n8n.legarec.fr').code).toBe(2);
    expect(run('keys', 'create', '--name', 'x', '--rate', '0').code).toBe(2);
    expect(run('inconnu').code).toBe(2);
  });
});
