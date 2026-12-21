import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { startService, type TestService } from '../../test/app';
import { readCsv } from '../csv/read';
import type { Source } from '../enrich/source';
import { runWork, type World } from './work';

const sample = fileURLToPath(new URL('../../exemples/fiches.csv', import.meta.url));
let folder = '';
let service: TestService | undefined;
beforeEach(() => (folder = mkdtempSync(join(tmpdir(), 'enrichment-work-'))));
afterEach(async () => {
  await service?.close();
  service = undefined;
  rmSync(folder, { recursive: true, force: true });
});

const HASH = { ENRICHMENT_HASH_KEY: 'test-only-hash-key-0123456789abcdef' };
async function run(argv: string[], world: Partial<World> = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const env = { ...HASH, ENRICHMENT_DATABASE: join(folder, 'e.sqlite'), ...world.env };
  const code = await runWork(argv, { out: (line) => out.push(line), err: (line) => err.push(line) }, { ...world, env });
  return { code, out: out.join('\n'), err: err.join('\n') };
}
/** Nothing outside answers: the register, the sites and VIES are all down. */
const down: Partial<World> = {
  resolve: async () => {
    throw new Error('down');
  },
};
const website: Source = {
  id: 'website',
  provides: ['phone'],
  applies: () => true,
  run: async (context) => context.report('phone', { value: '+33199001234', method: 'tel-link', confidence: 0.95, verifies: true }),
};

describe('enrichment csv', () => {
  it('works here, gives every line back even when nothing answers, and writes for its user alone', async () => {
    const target = join(folder, 'sortie.csv');
    const { code, err } = await run(['csv', sample, '--out', target], down);
    expect(code).toBe(0);
    expect(err).toContain('Société (company)');
    expect(err).not.toContain('Lefèvre');
    const table = readCsv(readFileSync(target, 'utf8'), 10);
    expect(table.rows.map((row) => row[0])).toEqual(['F-001', 'F-002', 'F-003', 'F-004', 'F-005']);
    expect(table.rows[4]?.[table.header.indexOf('Enrichissement')]).toBe('ligne inexploitable');
    expect(statSync(target).mode & 0o777).toBe(0o600);
  });

  it('works through the service, and leaves nothing behind there', async () => {
    service = await startService({}, undefined, [[website]]);
    service.parts.runner.start();
    const { token } = service.keys.create({ name: 'equipe' });
    const target = join(folder, 'sortie.csv');
    const { code } = await run(['csv', sample, '--out', target, '--api', service.url, '--format', 'plain'], {
      env: { ENRICHMENT_API_KEY: token },
      wait: () => new Promise((resolve) => setTimeout(resolve, 20)),
    });
    expect(code).toBe(0);
    const table = readCsv(readFileSync(target, 'utf8'), 10);
    expect(table.rows[1]?.[table.header.indexOf('enriched_phone')]).toBe('+33199001234');
    expect(service.db.prepare('SELECT COUNT(*) AS count FROM jobs').get()).toEqual({ count: 0 });
  });

  it('never writes over a file, and says what is wrong', async () => {
    const target = join(folder, 'deja.csv');
    writeFileSync(target, 'précieux');
    expect(await run(['csv', sample, '--out', target], down)).toMatchObject({ code: 1, err: expect.stringContaining('existe déjà') });
    expect(readFileSync(target, 'utf8')).toBe('précieux');
    const unknown = join(folder, 'inconnu.csv');
    writeFileSync(unknown, 'Alpha;Beta\n1;2');
    const other = join(folder, 'autre.csv');
    expect((await run(['csv', unknown, '--out', other], down)).err).toContain('Colonnes non reconnues');
    expect((await run(['csv', unknown, '--out', other, '--columns', 'company:Alpha,email:Beta'], down)).code).toBe(0);
    expect((await run(['csv', join(folder, 'absent.csv'), '--out', 'x'])).err).toContain('introuvable');
    expect((await run(['csv', sample])).code).toBe(2);
    expect((await run(['csv', sample, '--inconnu'])).code).toBe(2);
    expect((await run(['csv', sample, '--out', 'x.csv', '--api', 'http://api.exemple.fr'], { env: { ENRICHMENT_API_KEY: 'k' } })).err).toContain('https');
    expect((await run(['csv', sample, '--out', 'x.csv', '--api', 'https://api.exemple.fr'])).err).toContain('ENRICHMENT_API_KEY');
    expect((await run(['keys', 'list'])).code).toBeNull();
  });

  it('says which code the service refused with', async () => {
    service = await startService();
    const { code, err } = await run(['csv', sample, '--out', join(folder, 'x.csv'), '--api', service.url], { env: { ENRICHMENT_API_KEY: 'mauvaise' } });
    expect([code, err]).toEqual([1, 'Le service a refusé : 401 UNAUTHORIZED.']);
  });
});

describe('enrichment crm', () => {
  it('shows the changes without writing them', async () => {
    service = await startService({}, undefined, [[website]]);
    const { token } = service.keys.create({ name: 'crm' });
    const file = join(folder, 'crm.json');
    const mapping = {
      airtable: { base: 'appABCDEFGHIJKLMN', table: 'T' },
      read: { company: 'Société' },
      write: { phone: 'Téléphone' },
      provenance: 'Enrichissement',
    };
    writeFileSync(file, JSON.stringify(mapping));
    const methods: string[] = [];
    const world: Partial<World> = {
      env: { ENRICHMENT_API_KEY: token, ENRICHMENT_CRM_TOKEN: 'test' },
      resolve: async () => [{ address: '93.184.216.34', family: 4 }],
      transport: async (hop) => {
        methods.push(hop.method);
        return { status: 200, headers: {}, body: Buffer.from(JSON.stringify({ records: [{ id: 'rec1', fields: { Société: 'Exemple' } }] })), truncated: false };
      },
    };
    const { code, out } = await run(['crm', file, '--api', service.url], world);
    expect(code).toBe(0);
    expect(out).toContain('rec1\n  Téléphone : +33199001234 (vérifié, 0,95');
    expect(out).toContain('1 à compléter');
    expect(out).toContain('rien n’a été écrit');
    expect(methods).toEqual(['POST']);
  });

  it('asks for its key and for a mapping it can read', async () => {
    const file = join(folder, 'crm.json');
    writeFileSync(file, '{}');
    expect((await run(['crm', file])).err).toContain('Correspondance refusée');
    writeFileSync(file, readFileSync(new URL('../../exemples/crm-airtable.json', import.meta.url)));
    expect((await run(['crm', file])).err).toContain('ENRICHMENT_CRM_TOKEN');
    expect((await run(['crm'])).code).toBe(2);
  });
});
