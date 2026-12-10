import { Bucket, BucketError, checkedKey, type BucketKeys, type BucketPlace, type Connect } from './bucket';
import type { Files, Left, Storage } from './storage';

/**
 * The recordings of the calls (question 383, answer of 07/12/2026): in the bucket `legarec-enregistrements` alone, named in
 * Paramètres techniques › Stockage des fichiers and opened with its own two keys. As long as it is not there, nothing is
 * copied: the recording stays at 3CX, which keeps it a few days. Never on the disk of the server, nor in the bucket of the
 * documents. A recording copied there before (lot T, until 09/12/2026) is still read and erased there.
 */
export class Recordings {
  constructor(
    /** The bucket with its keys; `null` while it is not named, or its keys are not typed. */
    private readonly place: () => Promise<Files | null>,
    /** The storage of the files, for what was copied there before. */
    private readonly before: Pick<Storage, 'read' | 'erase'>,
    private readonly left: Left = () => undefined,
  ) {}

  /** Where a new recording goes; `null`: nothing is copied. */
  async bucket(): Promise<Files | null> {
    return this.place();
  }

  /** The bucket first; then the storage of the files, for a recording copied before the bucket. */
  async read(key: string): Promise<Buffer> {
    const checked = checkedKey(key);
    const bucket = await this.place();
    return (await bucket?.read(checked)) ?? this.before.read(checked);
  }

  /** Erased by the retention, wherever it is: whether it was still there. */
  async erase(key: string): Promise<boolean> {
    const checked = checkedKey(key);
    const bucket = await this.place();
    const there = (await bucket?.erase(checked)) ?? false;
    // A key drawn for the bucket is not on the disk; one of before may be: asked there too.
    const before = await this.before.erase(checked).catch((error: unknown) => {
      if (bucket) return false;
      throw error;
    });
    return there || before;
  }

  /** A file whose row was never written. Never fails: what stays is said by the name of its failure, and swept later. */
  async remove(files: Files, key: string): Promise<void> {
    try {
      await files.remove(checkedKey(key));
    } catch (error) {
      this.left(error instanceof BucketError ? error.code : 'Error');
    }
  }
}

/**
 * The bucket of the recordings in production, as long as it is named and its keys are typed; never outside production,
 * whatever is recorded: with keys in the vault, the real provider would be called.
 */
export function recordingsFor(
  nodeEnv: string,
  before: Pick<Storage, 'read' | 'erase'>,
  options: { place?: () => Promise<BucketPlace | null>; keys?: () => Promise<BucketKeys | null>; connect?: Connect; left?: Left } = {},
): Recordings {
  const { place, keys, connect, left } = options;
  if (nodeEnv !== 'production' || !place || !keys) return new Recordings(() => Promise.resolve(null), before, left);
  /** One client per bucket and region, as long as they stay the same. */
  let known: { name: string; bucket: Bucket } | undefined;
  return new Recordings(
    async () => {
      const named = await place();
      if (!named) return null;
      const name = `${named.bucket}@${named.region}`;
      if (known?.name !== name) known = { name, bucket: new Bucket(named, connect) };
      const found = await keys();
      return found ? known.bucket.with(found) : null;
    },
    before,
    left,
  );
}
