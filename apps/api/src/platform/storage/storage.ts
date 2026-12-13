import { createHash, randomUUID } from 'node:crypto';
import { chmod, lstat, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Bucket, BucketError, checkedKey, isKey, pathOf, type BucketKeys, type BucketPlace, type Connect } from './bucket';

export { FILE_MAX_BYTES } from '@legarec/contracts';

export interface Stored {
  key: string;
  size: number;
  sha256: string;
}

/** Something found in a place, by its name there (`ab/<key>` for a file); `modifiedAt` is `null` when the place does not tell. */
export interface Entry {
  name: string;
  modifiedAt: Date | null;
  /** Not a plain file (a folder, a link): never a file of the storage, whatever its name. */
  foreign?: true;
}

/**
 * What the storage holds, for the sweep of the files without a row. Only a name that is exactly a key drawn by `put`, at
 * its place, can be erased; anything else is `unknown`, and nobody touches it. A `part` is a writing of the disk that was
 * interrupted before its renaming: no row can point at it, its key was never given to anyone.
 */
export type Kept = { kind: 'file' | 'part'; key: string; modifiedAt: Date | null; erase(): Promise<void> } | { kind: 'unknown' };

/** Where the files are kept: under their key, whole, or not at all. */
export interface Files {
  write(key: string, bytes: Uint8Array): Promise<void>;
  /** `null`: no such file here. */
  read(key: string): Promise<Buffer | null>;
  /** Whether it was still there. */
  erase(key: string): Promise<boolean>;
  /** Gone, whether it was there or not. */
  remove(key: string): Promise<void>;
  /** Everything that is there, whatever its name. */
  list(): AsyncIterable<Entry>;
}

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === 'ENOENT';
/** A folder that is not there yet holds nothing. */
const entriesOf = async (folder: string) => {
  try {
    return await readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (missing(error)) return [];
    throw error;
  }
};

/** The disk of the server, in a folder of its own (a volume in production). */
export class Folder implements Files {
  constructor(private readonly folder: string) {}

  private path(key: string): string {
    return join(this.folder, pathOf(key));
  }

  /** Written whole, then renamed: a file half written is never read. */
  async write(key: string, bytes: Uint8Array): Promise<void> {
    const path = this.path(key);
    // Read and written by the API and the worker, by their common group (the folder keeps it: setgid), nobody else.
    const folder = join(this.folder, key.slice(0, 2));
    await mkdir(folder, { recursive: true });
    await chmod(folder, 0o2770);
    await writeFile(`${path}.part`, bytes);
    await chmod(`${path}.part`, 0o660);
    await rename(`${path}.part`, path);
  }

  async read(key: string): Promise<Buffer | null> {
    try {
      return await readFile(this.path(key));
    } catch (error) {
      if (missing(error)) return null;
      throw error;
    }
  }

  async erase(key: string): Promise<boolean> {
    try {
      await rm(this.path(key));
      return true;
    } catch (error) {
      if (missing(error)) return false;
      throw error;
    }
  }

  async remove(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
  }

  /** What an interrupted writing left beside the place of its file. */
  async discard(key: string): Promise<void> {
    await rm(`${this.path(key)}.part`, { force: true });
  }

  /**
   * The two levels written by `write`, and no deeper: a link is never followed, a folder under a folder never opened.
   */
  async *list(): AsyncGenerator<Entry> {
    for (const top of await entriesOf(this.folder)) {
      if (!top.isDirectory() || !/^[0-9a-f]{2}$/u.test(top.name)) {
        yield { name: top.name, modifiedAt: null, foreign: true };
        continue;
      }
      for (const entry of await entriesOf(join(this.folder, top.name))) {
        const name = `${top.name}/${entry.name}`;
        if (!entry.isFile()) {
          yield { name, modifiedAt: null, foreign: true };
          continue;
        }
        try {
          yield { name, modifiedAt: (await lstat(join(this.folder, name))).mtime };
        } catch (error) {
          // Erased since the folder was read.
          if (!missing(error)) throw error;
        }
      }
    }
  }
}

/** A file that could not be removed: the name of what went wrong, and nothing of the file. */
export type Left = (code: string) => void;

/**
 * Files of the documents, under a key drawn at random: never a name chosen by anyone, nor a personal data (CLAUDE.md).
 * On the disk of the server, always (13/12/2026): the API, which has no way out, reads and writes them there. When a
 * bucket is named and its keys are in the vault, the worker keeps a copy of each file in it, and brings back to the disk
 * a file that the bucket alone still holds (`copy`, every hour). Before, a file went to the bucket alone, out of reach of
 * the API: its preview and its download failed.
 */
export class Storage {
  private readonly folder: Folder;
  /**
   * The bucket with its keys; `null`: a bucket is named, but its keys are not in the vault, and what it holds is out of
   * reach, not absent; `undefined`: no bucket is named.
   */
  private readonly place: () => Promise<Files | null | undefined>;
  private readonly left: Left;
  /** A copy into the bucket that failed: the name of what went wrong, and nothing of the file. */
  private readonly notCopied: Left;

  private readonly path: string;

  constructor(folder: string, options: { bucket?: () => Promise<Files | null | undefined>; left?: Left; notCopied?: Left } = {}) {
    this.path = folder;
    this.folder = new Folder(folder);
    this.place = options.bucket ?? (() => Promise.resolve(undefined));
    this.left = options.left ?? (() => undefined);
    this.notCopied = options.notCopied ?? (() => undefined);
  }

  /**
   * The disk of the server alone, never copied into the bucket: for the files kept on the server like the logo, the images
   * of the signatures (12/12/2026). The worker reads and erases them on the same disk.
   */
  serverOnly(): Storage {
    return new Storage(this.path, { left: this.left });
  }

  /** The bucket, if it can be reached, and whether one is named. */
  private async where(): Promise<{ bucket: Files | null; expected: boolean }> {
    const found = await this.place();
    return { bucket: found ?? null, expected: found !== undefined };
  }

  /** On the disk of the server, then copied into the bucket when there is one (the worker alone reaches it). */
  async put(bytes: Uint8Array): Promise<Stored> {
    const key = randomUUID();
    await this.folder.write(key, bytes);
    await this.copyOut(key, bytes);
    return { key, size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') };
  }

  /**
   * The copy of a new file into the bucket. Never a failure of what wrote it: the file is on the disk, where it is read,
   * and the copy of the hour tries again (`copy`). What went wrong is said by its name alone.
   */
  private async copyOut(key: string, bytes: Uint8Array): Promise<void> {
    try {
      const { bucket, expected } = await this.where();
      if (expected && !bucket) this.notCopied('NoKeys');
      await bucket?.write(key, bytes);
    } catch (error) {
      this.notCopied(error instanceof BucketError ? error.code : 'Error');
    }
  }

  /**
   * The disk first: a key names one content, written once, so the copy of the bucket is never newer. Then the bucket, for
   * a file that it alone holds, put back on the disk on the way. A bucket that fails, or without its keys, is a failure for
   * what the disk does not hold: the file is out of reach, not absent.
   */
  async read(key: string): Promise<Buffer> {
    const checked = checkedKey(key);
    const local = await this.folder.read(checked);
    if (local) return local;
    const { bucket, expected } = await this.where();
    const found = await bucket?.read(checked);
    if (found) {
      // Back where the API reads it; a disk that refuses does not prevent this reading.
      await this.folder.write(checked, found).catch(() => this.notCopied('DiskWrite'));
      return found;
    }
    if (expected && !bucket) throw new BucketError('read', 'NoKeys');
    throw new Error('file not found');
  }

  /**
   * A file erased by the retention: whether it was still there (it is again after a restoration of the disk). A bucket
   * without its keys is a failure, after the disk: answering « nothing there » would leave in the bucket, uncounted, a
   * file that the retention has to erase.
   */
  async erase(key: string): Promise<boolean> {
    const checked = checkedKey(key);
    const { bucket, expected } = await this.where();
    const there = [(await bucket?.erase(checked)) ?? false, await this.folder.erase(checked)];
    if (expected && !bucket) throw new BucketError('erase', 'NoKeys');
    return there.includes(true);
  }

  /**
   * A file whose row was never written. Never fails because of the storage: it runs while a request is already failing, whose error must stay
   * the one that is told. What could not be removed is said by the name of its failure alone, and stays in the storage
   * without a row: the sweep of the night erases it later (sweep.ts).
   */
  async remove(key: string): Promise<void> {
    const checked = checkedKey(key);
    const tried = await Promise.allSettled([
      this.where().then(({ bucket, expected }) => {
        if (expected && !bucket) throw new BucketError('remove', 'NoKeys');
        return bucket?.remove(checked);
      }),
      this.folder.remove(checked),
    ]);
    for (const outcome of tried) if (outcome.status === 'rejected') this.left(outcome.reason instanceof BucketError ? outcome.reason.code : 'Error');
  }

  /**
   * What one place holds and the other does not, for the files that are copied (`copied` answers which keys of a list
   * name such a file): each one of the disk copied into the bucket, each one of the bucket alone brought back to the disk.
   * Nothing while no bucket is named; a bucket without its keys, or that fails, is a failure. A file without a row is the
   * sweep's (sweep.ts), never copied. Counts only.
   */
  async copy(copied: (keys: string[]) => Promise<string[]>): Promise<{ toBucket: number; toDisk: number }> {
    const { bucket, expected } = await this.where();
    if (!expected) return { toBucket: 0, toDisk: 0 };
    if (!bucket) throw new BucketError('list', 'NoKeys');
    const keysIn = async (place: Files) => {
      const keys = new Set<string>();
      for await (const { name, foreign } of place.list()) {
        const [, key] = /^[0-9a-f]{2}\/([^/]+)$/u.exec(name) ?? [];
        if (!foreign && key && isKey(key) && name === pathOf(key)) keys.add(key);
      }
      return keys;
    };
    const [onDisk, inBucket] = [await keysIn(this.folder), await keysIn(bucket)];
    const held = async (keys: string[]) => {
      const found: string[] = [];
      for (let start = 0; start < keys.length; start += COPY_BATCH) found.push(...(await copied(keys.slice(start, start + COPY_BATCH))));
      return found;
    };
    let [toBucket, toDisk] = [0, 0];
    for (const key of await held([...onDisk].filter((key) => !inBucket.has(key)))) {
      const bytes = await this.folder.read(key);
      if (!bytes) continue;
      await bucket.write(key, bytes);
      toBucket += 1;
    }
    for (const key of await held([...inBucket].filter((key) => !onDisk.has(key)))) {
      const bytes = await bucket.read(key);
      if (!bytes) continue;
      await this.folder.write(key, bytes);
      toDisk += 1;
    }
    return { toBucket, toDisk };
  }

  /**
   * Everything the two places hold, for the sweep (sweep.ts). A bucket without its keys is a failure before anything is
   * listed: what it holds is out of reach, not absent, and a count of the disk alone would be told as the whole.
   * Each file is erased where it was found, and nowhere else.
   */
  async *kept(): AsyncGenerator<Kept> {
    const { bucket, expected } = await this.where();
    if (expected && !bucket) throw new BucketError('list', 'NoKeys');
    for (const place of bucket ? [bucket, this.folder] : [this.folder]) {
      for await (const { name, modifiedAt, foreign } of place.list()) {
        const [, key, part] = /^[0-9a-f]{2}\/([^/]+?)(\.part)?$/u.exec(name) ?? [];
        // The key at the place `write` gives it; a `.part` exists on the disk only.
        if (foreign || !key || !isKey(key) || name !== `${pathOf(key)}${part ?? ''}` || (part && place !== this.folder)) yield { kind: 'unknown' };
        else if (part) yield { kind: 'part', key, modifiedAt, erase: () => this.folder.discard(key) };
        else yield { kind: 'file', key, modifiedAt, erase: async () => void (await place.erase(key)) };
      }
    }
  }
}

/** Keys asked at once whether a row holds them. */
const COPY_BATCH = 500;

/** Said in the journal by the name of the failure alone: neither the key of the file, nor anything of the bucket. */
export const fileLeft =
  (logger: { warn(fields: Record<string, unknown>, message: string): void }): Left =>
  (code) =>
    logger.warn({ kind: 'storage', errorType: code }, 'file left in the storage');

/** A copy into the bucket that failed, said in the journal the same way: the copy of the hour tries again. */
export const fileNotCopied =
  (logger: { warn(fields: Record<string, unknown>, message: string): void }): Left =>
  (code) =>
    logger.warn({ kind: 'storage', errorType: code }, 'file not copied to the bucket');

export interface StorageConfig {
  NODE_ENV: string;
  DOCUMENTS_DIR?: string | undefined;
}

/**
 * The folder of the configuration; outside production, without one, a folder of this process in the temporary one.
 * With a bucket named in Paramètres techniques › Stockage des fichiers (`place`, production only, given to the worker
 * alone), a copy in the bucket, as long as `keys` finds its two keys in the vault. Outside production, never a bucket,
 * whatever `place` says: with keys in the vault, the real provider would be called.
 */
export function storageFor(
  config: StorageConfig,
  options: {
    place?: () => Promise<BucketPlace | null>;
    keys?: () => Promise<BucketKeys | null>;
    connect?: Connect;
    left?: Left;
    notCopied?: Left;
  } = {},
): Storage {
  const folder = config.DOCUMENTS_DIR ?? (config.NODE_ENV === 'production' ? null : join(tmpdir(), `legarec-documents-${process.pid}`));
  if (!folder) throw new Error('DOCUMENTS_DIR expected');
  const left = { ...(options.left ? { left: options.left } : {}), ...(options.notCopied ? { notCopied: options.notCopied } : {}) };
  if (config.NODE_ENV !== 'production' || !options.place) return new Storage(folder, left);
  const place = options.place;
  const keys = options.keys ?? (() => Promise.resolve(null));
  /** One client per bucket and region, as long as they stay the same. */
  let known: { name: string; bucket: Bucket } | undefined;
  return new Storage(folder, {
    ...left,
    bucket: async () => {
      const named = await place();
      if (!named) return undefined;
      const name = `${named.bucket}@${named.region}`;
      if (known?.name !== name) known = { name, bucket: new Bucket(named, options.connect) };
      const found = await keys();
      return found ? known.bucket.with(found) : null;
    },
  });
}
