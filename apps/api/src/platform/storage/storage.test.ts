import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BucketError, pathOf, type BucketKeys } from './bucket';
import { fileLeft, fileNotCopied, Storage, storageFor, type Entry, type Files } from './storage';

const KEYS: BucketKeys = { accessKeyId: 'identifiant-fictif-QZKX', secretAccessKey: 'valeur-fictive-zz-KXPM' };
const bytes = (text: string) => new TextEncoder().encode(text);
const folders: string[] = [];
afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});
async function folder(): Promise<string> {
  const made = await mkdtemp(join(tmpdir(), 'legarec-storage-'));
  folders.push(made);
  return made;
}
/** Every file under a folder, by its path from it. */
const filesOf = async (root: string) =>
  (await readdir(root, { recursive: true, withFileTypes: true })).filter((entry) => entry.isFile()).map((entry) => entry.name);

/** A bucket of this test, in memory, that can be made to fail. */
class Memory implements Files {
  readonly objects = new Map<string, Buffer>();
  readonly asked: string[] = [];
  down = false;

  private ask(operation: 'write' | 'read' | 'erase' | 'remove', key: string) {
    this.asked.push(`${operation} ${key}`);
    if (this.down) throw new BucketError(operation, 'TimeoutError');
  }
  write(key: string, content: Uint8Array) {
    return Promise.resolve().then(() => {
      this.ask('write', key);
      this.objects.set(key, Buffer.from(content));
    });
  }
  read(key: string) {
    return Promise.resolve().then(() => {
      this.ask('read', key);
      return this.objects.get(key) ?? null;
    });
  }
  erase(key: string) {
    return Promise.resolve().then(() => {
      this.ask('erase', key);
      return this.objects.delete(key);
    });
  }
  remove(key: string) {
    return Promise.resolve().then(() => {
      this.ask('remove', key);
      this.objects.delete(key);
    });
  }
  // Listed by the tests of the sweep (sweep.test.ts).
  async *list(): AsyncGenerator<Entry> {
    yield* [];
  }
}

/** The same bucket, that lists what it holds under the paths of the disk, and can fail while doing so. */
class Listed extends Memory {
  override async *list() {
    if (this.down) throw new BucketError('list', 'TimeoutError');
    yield* [...this.objects.keys()].map((key) => ({ name: pathOf(key), modifiedAt: null }));
  }
}

describe('the files of the documents', () => {
  it('are kept on the disk without a bucket, under a key drawn at random, for the API and the worker alone', async () => {
    const root = await folder();
    const storage = new Storage(root);
    const stored = await storage.put(bytes('%PDF-1.4 essai'));
    expect(stored).toMatchObject({ size: 14, sha256: expect.stringMatching(/^[0-9a-f]{64}$/u) as string });
    expect(stored.key).toMatch(/^[0-9a-f-]{36}$/u);
    expect(await filesOf(root)).toEqual([stored.key]);
    expect((await stat(join(root, stored.key.slice(0, 2), stored.key))).mode & 0o777).toBe(0o660);
    expect((await storage.read(stored.key)).toString()).toBe('%PDF-1.4 essai');
    expect(await storage.erase(stored.key)).toBe(true);
    expect(await storage.erase(stored.key)).toBe(false);
    await expect(storage.read(stored.key)).rejects.toThrow('file not found');
    // Removing what is no longer there is not a failure.
    await storage.remove(stored.key);
  });

  it('are written to the disk and copied into the bucket when there is one, and read from the disk first (13/12/2026)', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket) });
    const stored = await storage.put(bytes('essai'));
    expect([...bucket.objects.keys()]).toEqual([stored.key]);
    expect(await filesOf(root)).toEqual([stored.key]);
    bucket.asked.length = 0;
    expect((await storage.read(stored.key)).toString()).toBe('essai');
    // The disk holds it: the bucket is not asked.
    expect(bucket.asked).toEqual([]);
    // The API, on the disk alone, reads it all the same.
    expect((await new Storage(root).read(stored.key)).toString()).toBe('essai');
    expect(await storage.erase(stored.key)).toBe(true);
    expect(await filesOf(root)).toEqual([]);
    expect(bucket.objects.size).toBe(0);
    expect(await storage.erase(stored.key)).toBe(false);
    await expect(storage.read(stored.key)).rejects.toThrow('file not found');
  });

  it('kept on the server, like the logo, never go to the bucket, even a bucket that answers (signatures, 12/12/2026)', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket) });
    const stored = await storage.serverOnly().put(bytes('signature'));
    expect(bucket.asked).toEqual([]);
    expect(bucket.objects.size).toBe(0);
    expect(await filesOf(root)).toEqual([stored.key]);
    // The worker reads them through its own storage, on the disk.
    expect((await storage.read(stored.key)).toString()).toBe('signature');
    expect(await storage.erase(stored.key)).toBe(true);
    expect(await filesOf(root)).toEqual([]);
  });

  it('written before the keys were typed stay on the disk alone, until the copy of the hour; later ones are copied at once', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    let keysTyped = false;
    const storage = new Storage(root, { bucket: () => Promise.resolve(keysTyped ? bucket : null) });
    const before = await storage.put(bytes('avant'));
    keysTyped = true;
    const after = await storage.put(bytes('après'));
    expect((await filesOf(root)).sort()).toEqual([before.key, after.key].sort());
    expect([...bucket.objects.keys()]).toEqual([after.key]);
    expect((await storage.read(before.key)).toString()).toBe('avant');
    expect((await storage.read(after.key)).toString()).toBe('après');
    expect(await storage.erase(before.key)).toBe(true);
    expect(await filesOf(root)).toEqual([after.key]);
    expect(bucket.objects.size).toBe(1);
  });

  it('bring back to the disk a file that the bucket alone holds, on its reading (13/12/2026)', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket) });
    const key = randomUUID();
    bucket.objects.set(key, Buffer.from('dans le bucket seul'));
    expect((await storage.read(key)).toString()).toBe('dans le bucket seul');
    expect(await filesOf(root)).toEqual([key]);
    // From now on, the API reads it on the disk.
    expect((await new Storage(root).read(key)).toString()).toBe('dans le bucket seul');
  });

  it('erases a file from both places when it is in both (a disk restored after the switch)', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const alone = new Storage(root);
    const stored = await alone.put(bytes('essai'));
    bucket.objects.set(stored.key, Buffer.from('essai'));
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket) });
    expect(await storage.erase(stored.key)).toBe(true);
    expect([await filesOf(root), bucket.objects.size]).toEqual([[], 0]);
  });

  it('with a bucket that fails: read and written on the disk all the same, the copy told by its failure alone; an erasure fails', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const said: string[] = [];
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket), notCopied: (code) => said.push(code) });
    const stored = await storage.put(bytes('essai'));
    const alone = randomUUID();
    bucket.objects.set(alone, Buffer.from('dans le bucket seul'));
    bucket.down = true;
    expect((await storage.read(stored.key)).toString()).toBe('essai');
    // The bucket alone holds it, and does not answer: out of reach, not absent.
    await expect(storage.read(alone)).rejects.toBeInstanceOf(BucketError);
    const other = await storage.put(bytes('autre'));
    expect((await filesOf(root)).sort()).toEqual([stored.key, other.key].sort());
    expect(said).toEqual(['TimeoutError']);
    expect(said.join()).not.toContain(other.key);
    await expect(storage.erase(stored.key)).rejects.toBeInstanceOf(BucketError);
    bucket.down = false;
    expect((await storage.read(alone)).toString()).toBe('dans le bucket seul');
  });

  it('with a bucket whose keys are missing: read from the disk, and out of reach, not absent, for what the disk does not hold', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const said: string[] = [];
    const storage = new Storage(root, { bucket: () => Promise.resolve(null), notCopied: (code) => said.push(code) });
    const inBucket = randomUUID();
    bucket.objects.set(inBucket, Buffer.from('dans le bucket'));
    // Revoked, or waiting for the Director: a new file is written to the disk, read there, and its copy waits.
    const onDisk = await storage.put(bytes('sur le disque'));
    expect(said).toEqual(['NoKeys']);
    expect((await storage.read(onDisk.key)).toString()).toBe('sur le disque');
    const error = await storage.read(inBucket).catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(BucketError);
    expect(error).toMatchObject({ operation: 'read', code: 'NoKeys' });
    await expect(storage.read(randomUUID())).rejects.toMatchObject({ code: 'NoKeys' });
    // Without any bucket in the configuration, a file that is nowhere is absent.
    await expect(new Storage(root).read(inBucket)).rejects.toThrow('file not found');
  });

  it('with a bucket whose keys are missing: an erasure fails, after the disk, instead of answering that nothing was there', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    let keysTyped = true;
    const storage = new Storage(root, { bucket: () => Promise.resolve(keysTyped ? bucket : null) });
    const inBucket = await storage.put(bytes('dans le bucket'));
    keysTyped = false;
    const onDisk = await storage.put(bytes('sur le disque'));
    for (const key of [inBucket.key, onDisk.key, randomUUID()]) await expect(storage.erase(key)).rejects.toMatchObject({ operation: 'erase', code: 'NoKeys' });
    // What the disk held is gone all the same; the bucket was not touched.
    expect([await filesOf(root), [...bucket.objects.keys()], bucket.asked.filter((asked) => asked.startsWith('erase'))]).toEqual([[], [inBucket.key], []]);
    // The next night, with the keys: erased, and counted.
    keysTyped = true;
    expect(await storage.erase(inBucket.key)).toBe(true);
  });

  it('remove what was just written without ever failing, and tell what was left by the name of the failure alone', async () => {
    const [root, bucket] = [await folder(), new Memory()];
    const left: string[] = [];
    let keysTyped = true;
    const storage = new Storage(root, { bucket: () => Promise.resolve(keysTyped ? bucket : null), left: (code) => left.push(code) });
    const stored = await storage.put(bytes('essai'));
    await storage.remove(stored.key);
    expect([bucket.objects.size, left]).toEqual([0, []]);
    // In one request to the bucket, without asking what is there.
    expect(bucket.asked.filter((asked) => !asked.startsWith('write'))).toEqual([`remove ${stored.key}`]);
    const kept = await storage.put(bytes('essai'));
    bucket.down = true;
    await expect(storage.remove(kept.key)).resolves.toBeUndefined();
    expect(left).toEqual(['TimeoutError']);
    bucket.down = false;
    keysTyped = false;
    const onDisk = await storage.put(bytes('sur le disque'));
    await expect(storage.remove(onDisk.key)).resolves.toBeUndefined();
    expect([await filesOf(root), left]).toEqual([[], ['TimeoutError', 'NoKeys']]);
    // The keys cannot even be read: the same.
    const blind = new Storage(root, { bucket: () => Promise.reject(new Error(`vault ${stored.key}`)), left: (code) => left.push(code) });
    await expect(blind.remove(stored.key)).resolves.toBeUndefined();
    expect(left.at(-1)).toBe('Error');
    expect(bucket.objects.has(kept.key)).toBe(true);
  });

  it('write in the journal the name of the failure, and nothing of the file', () => {
    const written: unknown[] = [];
    fileLeft({ warn: (fields, message) => written.push([fields, message]) })('AccessDenied');
    expect(written).toEqual([[{ kind: 'storage', errorType: 'AccessDenied' }, 'file left in the storage']]);
  });

  it('write to the disk when the keys cannot be read, the copy told as not made; a reading the disk cannot answer fails', async () => {
    const root = await folder();
    const said: string[] = [];
    const storage = new Storage(root, { bucket: () => Promise.reject(new Error('vault')), notCopied: (code) => said.push(code) });
    const stored = await storage.put(bytes('essai'));
    expect([await filesOf(root), said]).toEqual([[stored.key], ['Error']]);
    expect((await storage.read(stored.key)).toString()).toBe('essai');
    await expect(storage.read(randomUUID())).rejects.toThrow('vault');
  });

  it('say a copy not made in the journal by the name of the failure, and nothing of the file', () => {
    const written: unknown[] = [];
    fileNotCopied({ warn: (fields, message) => written.push([fields, message]) })('NoSuchBucket');
    expect(written).toEqual([[{ kind: 'storage', errorType: 'NoSuchBucket' }, 'file not copied to the bucket']]);
  });

  it('copy what one place holds and the other does not, for the files that are copied alone (13/12/2026)', async () => {
    const [root, bucket] = [await folder(), new Listed()];
    const received = await new Storage(root).put(bytes('reçu par l’API'));
    const signature = await new Storage(root).put(bytes('signature'));
    const alone = randomUUID();
    bucket.objects.set(alone, Buffer.from('dans le bucket seul'));
    const orphan = randomUUID();
    bucket.objects.set(orphan, Buffer.from('sans ligne'));
    const storage = new Storage(root, { bucket: () => Promise.resolve(bucket) });
    // Which keys name a file of a document or of an agreement: never the signature, nor a file without a row.
    const copied = (keys: string[]) => Promise.resolve(keys.filter((key) => key === received.key || key === alone));
    expect(await storage.copy(copied)).toEqual({ toBucket: 1, toDisk: 1 });
    expect([...bucket.objects.keys()].sort()).toEqual([received.key, alone, orphan].sort());
    expect((await filesOf(root)).sort()).toEqual([received.key, signature.key, alone].sort());
    expect(await storage.copy(copied)).toEqual({ toBucket: 0, toDisk: 0 });
    // Without a bucket named, nothing; a bucket without its keys, or that fails, is a failure.
    expect(await new Storage(root).copy(copied)).toEqual({ toBucket: 0, toDisk: 0 });
    await expect(new Storage(root, { bucket: () => Promise.resolve(null) }).copy(copied)).rejects.toMatchObject({ code: 'NoKeys' });
    bucket.down = true;
    await expect(storage.copy(copied)).rejects.toBeInstanceOf(BucketError);
  });

  it.each(['', '..', '../../etc/passwd', '/etc/passwd', 'ab/../../x', `${randomUUID()}/../x`, randomUUID().toUpperCase(), `${randomUUID()}.part`])(
    'are never looked for under a key that is not one, with or without a bucket: %j',
    async (key) => {
      const [root, bucket] = [await folder(), new Memory()];
      for (const storage of [
        new Storage(root),
        new Storage(root, { bucket: () => Promise.resolve(bucket) }),
        new Storage(root, { bucket: () => Promise.reject(new Error('vault')) }),
      ])
        for (const work of [() => storage.read(key), () => storage.erase(key), () => storage.remove(key)])
          await expect(work()).rejects.toThrow('invalid storage key');
      expect(bucket.asked).toEqual([]);
    },
  );
});

describe('the storage of the configuration', () => {
  const connected: { bucket: string; region: string; keys: BucketKeys }[] = [];
  const memory = new Memory();
  /** A client of this test that answers like S3, over the same memory. */
  const connect = (place: { bucket: string; region: string }, keys: BucketKeys) => {
    connected.push({ ...place, keys });
    return {
      send: async (command: { constructor: { name: string }; input: { Key?: string; Body?: unknown } }) => {
        const key = command.input.Key!.slice(3);
        if (command.constructor.name === 'PutObjectCommand') await memory.write(key, command.input.Body as Uint8Array);
        return {};
      },
    };
  };

  const PLACE = { bucket: 'legarec-essai', region: 'eu-west-par' };

  it('requires a folder in production, and draws one of this process elsewhere', async () => {
    expect(() => storageFor({ NODE_ENV: 'production' })).toThrow('DOCUMENTS_DIR expected');
    expect(() => storageFor({ NODE_ENV: 'production' }, { place: () => Promise.resolve(PLACE) })).toThrow('DOCUMENTS_DIR expected');
    const stored = await storageFor({ NODE_ENV: 'test' }).put(bytes('essai'));
    const own = join(tmpdir(), `legarec-documents-${process.pid}`);
    expect(await filesOf(own)).toContain(stored.key);
    await rm(join(own, stored.key.slice(0, 2), stored.key));
  });

  it('copies into the bucket with its name, its region and the two keys of the vault, as soon as both are there; the disk holds all', async () => {
    const root = await folder();
    let keys: BucketKeys | null = null;
    let asked = 0;
    const read = () => Promise.resolve((asked += 1)).then(() => keys);
    const storage = storageFor({ NODE_ENV: 'production', DOCUMENTS_DIR: root }, { place: () => Promise.resolve(PLACE), keys: read, connect: connect as never });
    const onDisk = await storage.put(bytes('avant'));
    expect([await filesOf(root), connected, asked]).toEqual([[onDisk.key], [], 1]);
    keys = KEYS;
    const inBucket = await storage.put(bytes('après'));
    expect(connected).toEqual([{ bucket: 'legarec-essai', region: 'eu-west-par', keys: KEYS }]);
    expect([...memory.objects.keys()]).toEqual([inBucket.key]);
    expect((await filesOf(root)).sort()).toEqual([onDisk.key, inBucket.key].sort());
    // The same keys: the same client.
    await storage.put(bytes('encore'));
    expect(connected).toHaveLength(1);
  });

  it.each(['test', 'development'])('never uses a bucket outside production (%s), whatever is set', async (NODE_ENV) => {
    connected.length = 0;
    const root = await folder();
    let asked = 0;
    const storage = storageFor(
      { NODE_ENV, DOCUMENTS_DIR: root },
      { place: () => Promise.resolve(PLACE), keys: () => Promise.resolve((asked += 1)).then(() => KEYS), connect: connect as never },
    );
    const stored = await storage.put(bytes('essai'));
    expect([await filesOf(root), asked, connected]).toEqual([[stored.key], 0, []]);
  });

  it('stays on the disk alone while no bucket is set; copies into the bucket once it is, without a restart', async () => {
    connected.length = 0;
    const root = await folder();
    let place: { bucket: string; region: string } | null = null;
    const storage = storageFor(
      { NODE_ENV: 'production', DOCUMENTS_DIR: root },
      { place: () => Promise.resolve(place), keys: () => Promise.resolve(KEYS), connect: connect as never },
    );
    const before = await storage.put(bytes('avant'));
    expect([await filesOf(root), connected]).toEqual([[before.key], []]);
    place = PLACE;
    const after = await storage.put(bytes('après'));
    expect(connected).toEqual([{ ...PLACE, keys: KEYS }]);
    expect([...memory.objects.keys()]).toContain(after.key);
    expect((await filesOf(root)).sort()).toEqual([before.key, after.key].sort());
  });
});
