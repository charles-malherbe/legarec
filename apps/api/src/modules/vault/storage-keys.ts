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
 * The password of `legarec-lecture` on the SFTP server of the archives (12/12/2026), read by the team alone, to play a
 * recording: opened here, kept five minutes in memory. `null` while it is not typed.
 */
export const archivePassword = (vault: Pick<Vault, 'open'>, read: Read): (() => Promise<string | null>) => {
  let known: { password: string | null; until: number } | undefined;
  return async () => {
    if (known && known.until > Date.now()) return known.password;
    const [row] = await read((tx) => tx.$queryRaw<{ id: string | null; value_cipher: Uint8Array | null }[]>`SELECT * FROM app.recordings_sftp_password()`);
    const password = row?.id && row.value_cipher ? vault.open(row.id, row.value_cipher) : null;
    known = { password, until: Date.now() + (password ? KEPT_MS : ABSENT_KEPT_MS) };
    return password;
  };
};
