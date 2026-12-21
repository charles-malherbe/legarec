import { closeSync, existsSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { Vault } from '../crypto/vault';
import { openDatabase, transaction, type Database } from './database';

const cell = z.union([z.string(), z.number(), z.null()]);
const row = z.record(z.string(), cell);
const content = z.object({ version: z.literal(1), createdAt: z.iso.datetime(), api_keys: z.array(row), optout: z.array(row) });
type Content = z.infer<typeof content>;

/** What cannot be found again: the keys and the opt-out list. The jobs and the cache are not kept longer by being copied. */
const TABLES = { api_keys: 'id', optout: 'kind, digest' } as const;
const PLACE = 'backup';
const NAME = /^enrichment-\d{8}T\d{6}Z\.enc$/u;
const EVERY_MS = 23 * 3_600_000;

/**
 * Backups of the service: one encrypted file a day (AES-256-GCM, under a key drawn from `ENRICHMENT_HASH_KEY`, without which
 * the digests they hold would be useless anyway). Each one is read back and restored in memory before it counts.
 */
export class Backups {
  constructor(
    private readonly db: Database,
    private readonly vault: Vault,
    private readonly folder: string,
    private readonly days: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** The names, the latest first. */
  list(): string[] {
    if (!existsSync(this.folder)) return [];
    return readdirSync(this.folder)
      .filter((name) => NAME.test(name))
      .sort()
      .reverse();
  }

  /** One backup when the last one is a day old. Null: nothing to do yet. */
  daily(): string | null {
    const last = this.list()[0];
    return last && this.now().getTime() - dateOf(last) < EVERY_MS ? null : this.make();
  }

  make(): string {
    const name = `enrichment-${this.now()
      .toISOString()
      .replace(/[-:]|\.\d+/gu, '')}.enc`;
    const path = join(this.folder, name);
    const partial = `${path}.partial`;
    const sealed = this.vault.close(
      PLACE,
      transaction(this.db, () => this.read()),
    );
    try {
      const file = openSync(partial, 'w', 0o600);
      try {
        writeSync(file, sealed);
        fsyncSync(file);
      } finally {
        closeSync(file);
      }
      this.prove(partial);
      renameSync(partial, path);
    } finally {
      rmSync(partial, { force: true });
    }
    // Past their time; never the last one, whatever its age.
    const oldest = this.now().getTime() - this.days * 86_400_000;
    for (const old of this.list().slice(1)) if (dateOf(old) < oldest) rmSync(join(this.folder, old), { force: true });
    return name;
  }

  /**
   * Puts back what is missing, and changes nothing of what is there: a key revoked since stays revoked, an opposition received
   * since stays. Returns how many lines came back.
   */
  restore(name: string): { keys: number; optouts: number } {
    if (!NAME.test(name)) throw new Error('Not the name of a backup.');
    return put(this.db, this.open(join(this.folder, name)));
  }

  private read(): Content {
    const all = (table: keyof typeof TABLES) => this.db.prepare(`SELECT * FROM ${table} ORDER BY ${TABLES[table]}`).all();
    return content.parse({ version: 1, createdAt: this.now().toISOString(), api_keys: all('api_keys'), optout: all('optout') });
  }

  private open(path: string): Content {
    return content.parse(this.vault.open(PLACE, readFileSync(path)));
  }

  private prove(path: string): void {
    const saved = this.open(path);
    const trial = openDatabase(':memory:');
    try {
      const { keys, optouts } = put(trial, saved);
      if (keys !== saved.api_keys.length || optouts !== saved.optout.length) throw new Error('This backup does not restore.');
    } finally {
      trial.close();
    }
  }
}

function dateOf(name: string): number {
  return Date.parse(name.replace(/^enrichment-(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z\.enc$/u, '$1-$2-$3T$4:$5:$6Z'));
}

function put(db: Database, saved: Content): { keys: number; optouts: number } {
  const into = (table: keyof typeof TABLES, rows: Content['optout']) => {
    const columns = (db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((column) => column.name);
    let count = 0;
    for (const item of rows) {
      const known = columns.filter((column) => column in item);
      const marks = known.map(() => '?').join(', ');
      count += Number(
        db.prepare(`INSERT OR IGNORE INTO ${table} (${known.join(', ')}) VALUES (${marks})`).run(...known.map((column) => item[column] ?? null)).changes,
      );
    }
    return count;
  };
  return transaction(db, () => ({ keys: into('api_keys', saved.api_keys), optouts: into('optout', saved.optout) }));
}
