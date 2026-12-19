import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/**
 * The only file the service keeps. What it may hold is a closed list (README, « Données conservées »): API keys (digests),
 * the opt-out list (HMAC digests), jobs and their results until purged, the cache of verifications, and the e-mail format of
 * each domain. Never a base of contacts.
 *
 * Each migration runs once, in order, inside a transaction; `user_version` says how many have run.
 */
const MIGRATIONS: string[] = [
  `CREATE TABLE api_keys (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     digest TEXT NOT NULL UNIQUE,
     admin INTEGER NOT NULL DEFAULT 0,
     rate_per_minute INTEGER NOT NULL,
     webhook_origin TEXT,
     created_at TEXT NOT NULL,
     last_used_at TEXT,
     revoked_at TEXT
   );
   CREATE UNIQUE INDEX api_keys_live_name ON api_keys(name) WHERE revoked_at IS NULL;
   CREATE TABLE optout (
     kind TEXT NOT NULL CHECK (kind IN ('email', 'domain', 'siren')),
     digest TEXT NOT NULL,
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL,
     PRIMARY KEY (kind, digest)
   ) WITHOUT ROWID;`,
  `CREATE TABLE cache (
     digest TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     checked_at TEXT NOT NULL
   ) WITHOUT ROWID;
   CREATE INDEX cache_checked_at ON cache(checked_at);`,
  // SMTP conversations held with a domain on a day (src/verify/limits.ts): the digest of the domain, never the domain.
  `CREATE TABLE smtp_probes (
     digest TEXT NOT NULL,
     day TEXT NOT NULL,
     count INTEGER NOT NULL,
     PRIMARY KEY (digest, day)
   ) WITHOUT ROWID;`,
];

export type Database = DatabaseSync;

export function openDatabase(path: string): Database {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  migrate(db);
  return db;
}

export function migrate(db: Database): void {
  const { user_version: done } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  for (let index = done; index < MIGRATIONS.length; index += 1) {
    transaction(db, () => {
      db.exec(MIGRATIONS[index] ?? '');
      db.exec(`PRAGMA user_version = ${index + 1}`);
    });
  }
}

/** All or nothing. Not reentrant: SQLite has a single writer, and the service never nests them. */
export function transaction<T>(db: Database, work: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
