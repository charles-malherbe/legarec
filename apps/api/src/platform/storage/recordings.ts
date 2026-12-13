import { createHash } from 'node:crypto';
import { readFile, realpath, stat } from 'node:fs/promises';
import { posix, sep } from 'node:path';
import SftpClient from 'ssh2-sftp-client';
import { checkedKey } from './bucket';
import type { Storage } from './storage';

/** The SFTP server of the firm where 3CX archives the recordings (12/12/2026), as Paramètres techniques › Téléphonie says it. */
export interface ArchivePlace {
  host: string;
  port: number;
  user: string;
  /** Absolute; the paths noted by the worker are relative to it. */
  folder: string;
  /** `SHA256:…`, as `ssh-keygen -l` shows it: any other key of the server is refused. */
  fingerprint: string;
}

/**
 * Where a recording read on the server may be: what the column `call_recordings.archive_path` accepts. 3CX names its files
 * `[Name%20Surname]_104-0612345678_20261113083631(12).mp3` (13/12/2026): brackets and percent signs included.
 */
export const ARCHIVE_PATH = /^[A-Za-z0-9_.()+ %,'!~[\]-]+(?:\/[A-Za-z0-9_.()+ %,'!~[\]-]+)*$/u;
export const isArchivePath = (path: string): boolean =>
  path.length <= 500 && ARCHIVE_PATH.test(path) && !path.split('/').some((part) => part === '.' || part === '..');
/** As the recordings read at 3CX before: never more than this in memory. */
export const ARCHIVED_MAX_BYTES = 25 * 1024 * 1024;
const TIMEOUT_MS = 10_000;

/** What went wrong on the server, by a name of a closed list: never what it answered. */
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

/** The fingerprint of a key of a server, as OpenSSH prints it. */
export const fingerprintOf = (key: Buffer): string => `SHA256:${createHash('sha256').update(key).digest('base64').replace(/=+$/u, '')}`;

/** The part of `ssh2-sftp-client` used here, so that the tests give their own. */
export interface SftpSession {
  connect(options: {
    host: string;
    port: number;
    username: string;
    password: string;
    readyTimeout: number;
    hostVerifier: (key: Buffer) => boolean;
  }): Promise<unknown>;
  stat(path: string): Promise<{ size: number; isFile: boolean }>;
  get(path: string): Promise<unknown>;
  end(): Promise<unknown>;
}

/**
 * The server of the firm, with the account `legarec-lecture`: read only, one connection per listening, closed at once. The
 * key of the server must be the one typed, or nothing is sent, not even the password.
 */
export class SftpArchive implements Archive {
  constructor(
    private readonly place: ArchivePlace,
    private readonly password: string,
    private readonly session: () => SftpSession = () => new SftpClient() as unknown as SftpSession,
  ) {}

  async read(path: string): Promise<Buffer> {
    if (!isArchivePath(path)) throw new ArchiveError('MISSING');
    const full = posix.join(this.place.folder, path);
    const wanted = this.place.fingerprint.replace(/=+$/u, '');
    const sftp = this.session();
    try {
      try {
        await sftp.connect({
          host: this.place.host,
          port: this.place.port,
          username: this.place.user,
          password: this.password,
          readyTimeout: TIMEOUT_MS,
          hostVerifier: (key) => fingerprintOf(key) === wanted,
        });
      } catch {
        throw new ArchiveError('UNREACHABLE');
      }
      const info = await sftp.stat(full).catch(() => null);
      if (!info?.isFile) throw new ArchiveError('MISSING');
      if (info.size > ARCHIVED_MAX_BYTES) throw new ArchiveError('TOO_LARGE');
      const data = await sftp.get(full).catch(() => {
        throw new ArchiveError('UNREACHABLE');
      });
      if (!Buffer.isBuffer(data) || data.byteLength > ARCHIVED_MAX_BYTES) throw new ArchiveError('UNREACHABLE');
      return data;
    } finally {
      await sftp.end().catch(() => undefined);
    }
  }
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
 * The recordings of the calls. Since 12/12/2026, 3CX archives them on the SFTP server of the firm and Legarec copies
 * nothing: a recording is read there to be played. One copied before (lot T, encrypted) is still read and erased in the
 * storage of the files, until its 6 months are over.
 */
export class Recordings {
  constructor(
    /** The server with its password; `null` while it is not set, or outside production without a simulation. */
    private readonly archive: () => Promise<Archive | null>,
    private readonly before: Pick<Storage, 'read' | 'erase'>,
  ) {}

  /** A recording archived by 3CX; `null`: no server to read it from. */
  async archived(path: string): Promise<Buffer | null> {
    const archive = await this.archive();
    return archive ? archive.read(path) : null;
  }

  /** A recording copied before 12/12/2026, encrypted. */
  async read(key: string): Promise<Buffer> {
    return this.before.read(checkedKey(key));
  }

  /** Erased by the retention: whether it was still there. Nothing is ever erased on the server of the firm. */
  async erase(key: string): Promise<boolean> {
    return this.before.erase(checkedKey(key));
  }
}

/**
 * The archives in production: the folder given to the container when the SFTP server is on this machine (12/12/2026),
 * whatever Paramètres techniques says; otherwise the server set there, as long as its password is typed. Outside
 * production, `simulated` (a short silence), never the real archives, whatever is recorded.
 */
export function recordingsFor(
  nodeEnv: string,
  before: Pick<Storage, 'read' | 'erase'>,
  options: {
    folder?: string | undefined;
    place?: () => Promise<ArchivePlace | null>;
    password?: () => Promise<string | null>;
    simulated?: Archive;
    session?: () => SftpSession;
  } = {},
): Recordings {
  const { folder, place, password, simulated, session } = options;
  if (nodeEnv !== 'production') return new Recordings(() => Promise.resolve(simulated ?? null), before);
  if (folder) {
    const archive = new FolderArchive(folder);
    return new Recordings(() => Promise.resolve(archive), before);
  }
  if (!place || !password) return new Recordings(() => Promise.resolve(null), before);
  return new Recordings(async () => {
    const [where, secret] = await Promise.all([place(), password()]);
    return where && secret ? new SftpArchive(where, secret, session) : null;
  }, before);
}
