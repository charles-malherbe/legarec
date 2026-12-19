import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ApiKeys } from '../auth/api-keys';
import { Digests } from '../crypto/digest';
import { Vault } from '../crypto/vault';
import { OptOutList } from '../optout/optout';
import { Backups } from './backup';
import { openDatabase } from './database';

const SECRET = 'test-only-hash-key-0123456789abcdef';
let folder = '';
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), 'enrichment-backup-'))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

function service(secret = SECRET) {
  const db = openDatabase(':memory:');
  const digests = new Digests(secret);
  let now = new Date('2026-12-19T01:00:00Z');
  return {
    db,
    keys: new ApiKeys(db, digests, 60),
    optOut: new OptOutList(db, digests),
    backups: new Backups(db, new Vault(secret), folder, 30, () => now),
    at: (date: string) => void (now = new Date(date)),
  };
}

describe('the backups of the service', () => {
  it('bring back the keys and the opt-out list on an empty file, and nothing else', () => {
    const before = service();
    const { token } = before.keys.create({ name: 'n8n', admin: false });
    before.optOut.add('email', 'marie@exemple.fr', 'k');
    before.db.prepare('INSERT INTO cache VALUES (?, ?, ?)').run('d', 'secret-of-the-cache', '2026-12-19T00:00:00Z');
    const name = before.backups.make();
    const bytes = readFileSync(join(folder, name)).toString('latin1');
    for (const text of ['n8n', 'optout', 'secret-of-the-cache']) expect(bytes).not.toContain(text);
    expect(statSync(join(folder, name)).mode & 0o777).toBe(0o600);

    const after = service();
    expect(after.backups.restore(name)).toEqual({ keys: 1, optouts: 1 });
    expect(after.keys.verify(token)?.name).toBe('n8n');
    expect(after.optOut.refusals({ email: 'marie@exemple.fr' })).toEqual(['email']);
    expect(after.db.prepare('SELECT count(*) AS n FROM cache').get()).toEqual({ n: 0 });
  });

  it('never give back a key revoked since, nor lose an opposition received since', () => {
    const { keys, optOut, backups } = service();
    const { token } = keys.create({ name: 'n8n', admin: false });
    const name = backups.make();
    keys.revoke('n8n');
    optOut.add('domain', 'exemple.fr', 'k');
    expect(backups.restore(name)).toEqual({ keys: 0, optouts: 0 });
    expect(keys.verify(token)).toBeNull();
    expect(optOut.refusals({ domain: 'exemple.fr' })).toEqual(['domain']);
  });

  it('are made once a day, and go after their time, the last one excepted', () => {
    const { backups, at } = service();
    const first = backups.daily();
    expect(first).toBe('enrichment-20261219T010000Z.enc');
    at('2026-12-19T12:00:00Z');
    expect(backups.daily()).toBeNull();
    at('2026-12-20T01:00:00Z');
    expect(backups.daily()).toBe('enrichment-20261220T010000Z.enc');
    at('2027-02-20T01:00:00Z');
    expect(backups.daily()).toBe('enrichment-20270220T010000Z.enc');
    expect(readdirSync(folder)).toEqual(['enrichment-20270220T010000Z.enc']);
  });

  it('are refused when damaged, made under another key, or asked by a path', () => {
    const { backups } = service();
    const name = backups.make();
    expect(() => service('another-hash-key-0123456789abcdefgh').backups.restore(name)).toThrow();
    const bytes = readFileSync(join(folder, name));
    bytes[40]! ^= 1;
    writeFileSync(join(folder, name), bytes);
    expect(() => backups.restore(name)).toThrow();
    expect(() => backups.restore(`../${name}`)).toThrow('Not the name');
  });
});
