import type { Transaction } from '../../platform/database/database';
import type { BucketKeys } from '../../platform/storage/bucket';
import type { Vault } from './vault';

const KEPT_MS = 300_000;
const ABSENT_KEPT_MS = 30_000;

type Read = <T>(work: (tx: Transaction) => Promise<T>) => Promise<T>;
type Rows = { name: string; id: string; value_cipher: Uint8Array }[];

/** Two keys of a bucket, read encrypted by a function of PostgreSQL, opened here, kept five minutes in memory. */
function bucketKeys(
  vault: Pick<Vault, 'open'>,
  read: Read,
  rows: (tx: Transaction) => Promise<Rows>,
  names: [string, string],
): () => Promise<BucketKeys | null> {
  let known: { keys: BucketKeys | null; until: number } | undefined;
  return async () => {
    if (known && known.until > Date.now()) return known.keys;
    const found = await read(rows);
    const value = (name: string) => {
      const row = found.find((candidate) => candidate.name === name);
      return row ? vault.open(row.id, row.value_cipher) : null;
    };
    const [accessKeyId, secretAccessKey] = [value(names[0]), value(names[1])];
    const keys = accessKeyId && secretAccessKey ? { accessKeyId, secretAccessKey } : null;
    known = { keys, until: Date.now() + (keys ? KEPT_MS : ABSENT_KEPT_MS) };
    return keys;
  };
}

/**
 * The two keys of the bucket of the documents, typed in Paramètres techniques > Secrets: read encrypted by a function of
 * PostgreSQL, opened here, kept five minutes in memory (a renewed key is taken within that time). `null` without both:
 * the files then stay on the disk of the server.
 */
export const storageKeys = (vault: Pick<Vault, 'open'>, read: Read): (() => Promise<BucketKeys | null>) =>
  bucketKeys(vault, read, (tx) => tx.$queryRaw<Rows>`SELECT name, id, value_cipher FROM app.storage_keys()`, ['S3_ACCESS_KEY', 'S3_SECRET_KEY']);

/**
 * The two keys of the bucket of the recordings of the calls (question 383; one key per bucket, decision of 26/11/2026),
 * read by the team and the worker alone. `null` without both: no recording is copied.
 */
export const recordingKeys = (vault: Pick<Vault, 'open'>, read: Read): (() => Promise<BucketKeys | null>) =>
  bucketKeys(vault, read, (tx) => tx.$queryRaw<Rows>`SELECT name, id, value_cipher FROM app.recording_keys()`, [
    'S3_RECORDINGS_ACCESS_KEY',
    'S3_RECORDINGS_SECRET_KEY',
  ]);
