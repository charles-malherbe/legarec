import { readFile, realpath, stat } from 'node:fs/promises';
import { posix, sep } from 'node:path';
import { checkedKey } from './bucket';
import type { Storage } from './storage';

/**
 * Where a recording read on the server may be: what the column `call_recordings.archive_path` accepts. 3CX names its files
 * `[Name%20Surname]_104-0612345678_20261113083631(12).mp3` (13/12/2026): brackets and percent signs included.
 */
export const ARCHIVE_PATH = /^[A-Za-z0-9_.()+ %,'!~[\]-]+(?:\/[A-Za-z0-9_.()+ %,'!~[\]-]+)*$/u;
export const isArchivePath = (path: string): boolean =>
  path.length <= 500 && ARCHIVE_PATH.test(path) && !path.split('/').some((part) => part === '.' || part === '..');
/** As the recordings read at 3CX before: never more than this in memory. */
export const ARCHIVED_MAX_BYTES = 25 * 1024 * 1024;

/** What went wrong in the folder of the archives, by a name of a closed list. */
export class ArchiveError extends Error {
  override readonly name = 'ArchiveError';
  constructor(readonly code: 'UNREACHABLE' | 'MISSING' | 'TOO_LARGE') {
    super(code);
  }
}

/** The recordings archived by 3CX, read one at a time. */
export interface Archive {
  read(path: string): Promise<Buffer>;
}

/**
 * The SFTP server on this machine (12/12/2026): its folder of the recordings, given read only to the container of the API
 * (`ARCHIVES_DIR`), read without any network, account or password. A path that leads out of it, by a link or otherwise,
 * reads nothing.
 */
export class FolderArchive implements Archive {
  constructor(private readonly folder: string) {}

  async read(path: string): Promise<Buffer> {
    if (!isArchivePath(path)) throw new ArchiveError('MISSING');
    let root: string;
    try {
      root = await realpath(this.folder);
    } catch {
      throw new ArchiveError('UNREACHABLE');
    }
    const full = await realpath(posix.join(root, path)).catch(() => null);
    if (!full?.startsWith(root + sep)) throw new ArchiveError('MISSING');
    const info = await stat(full).catch(() => null);
    if (!info?.isFile()) throw new ArchiveError('MISSING');
    if (info.size > ARCHIVED_MAX_BYTES) throw new ArchiveError('TOO_LARGE');
    const data = await readFile(full).catch(() => {
      throw new ArchiveError('UNREACHABLE');
    });
    if (data.byteLength > ARCHIVED_MAX_BYTES) throw new ArchiveError('TOO_LARGE');
    return data;
  }
}

/**
 * The recordings of the calls. Since 12/12/2026, 3CX archives them on the SFTP server of this machine and Legarec copies
 * nothing: a recording is read in its folder to be played. One copied before (lot T, encrypted) is still read and erased in the
 * storage of the files, until its 6 months are over.
 */
export class Recordings {
  constructor(
    /** The folder of the archives; `null` without it, or outside production without a simulation. */
    private readonly archive: () => Promise<Archive | null>,
    private readonly before: Pick<Storage, 'read' | 'erase'>,
  ) {}

  /** A recording archived by 3CX; `null`: no folder to read it from. */
  async archived(path: string): Promise<Buffer | null> {
    const archive = await this.archive();
    return archive ? archive.read(path) : null;
  }

  /** A recording copied before 12/12/2026, encrypted. */
  async read(key: string): Promise<Buffer> {
    return this.before.read(checkedKey(key));
  }

  /** Erased by the retention: whether it was still there. Nothing is ever erased in the folder of the archives. */
  async erase(key: string): Promise<boolean> {
    return this.before.erase(checkedKey(key));
  }
}

/**
 * The archives in production: the folder of the SFTP server of this machine, given read only to the container
 * (`ARCHIVES_DIR`, 12/12/2026). Outside production, `simulated` (a short silence), never the real archives, whatever is
 * recorded. The SFTP server outside this machine, read with the account `legarec-lecture`, is gone (13/12/2026).
 */
export function recordingsFor(
  nodeEnv: string,
  before: Pick<Storage, 'read' | 'erase'>,
  options: { folder?: string | undefined; simulated?: Archive } = {},
): Recordings {
  const { folder, simulated } = options;
  if (nodeEnv !== 'production') return new Recordings(() => Promise.resolve(simulated ?? null), before);
  if (!folder) return new Recordings(() => Promise.resolve(null), before);
  const archive = new FolderArchive(folder);
  return new Recordings(() => Promise.resolve(archive), before);
}
