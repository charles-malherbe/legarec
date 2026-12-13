import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, mkdirSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARCHIVED_MAX_BYTES,
  ArchiveError,
  FolderArchive,
  fingerprintOf,
  isArchivePath,
  recordingsFor,
  SftpArchive,
  type ArchivePlace,
  type SftpSession,
} from './recordings';

// The SFTP server of the firm where 3CX archives the recordings (12/12/2026): read only, one file at a time, the key of the
// server checked against the fingerprint typed before anything is sent.
const serverKey = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' });
const place: ArchivePlace = { host: 'sftp.exemple.fr', port: 2222, user: 'legarec-lecture', folder: '/archives', fingerprint: fingerprintOf(serverKey) };

/** Stands for the server: its key, its files, and what was asked. */
function server(files: Record<string, number | Buffer>, key = serverKey) {
  const asked: string[] = [];
  let ended = 0;
  const session = (): SftpSession => ({
    connect: async (options) => {
      asked.push(`connect ${options.host}:${options.port} ${options.username}`);
      if (!options.hostVerifier(key)) throw new Error('host key refused');
    },
    stat: async (path) => {
      asked.push(`stat ${path}`);
      const found = files[path];
      if (found === undefined) throw new Error('no such file');
      return { size: typeof found === 'number' ? found : found.byteLength, isFile: true };
    },
    get: async (path) => {
      asked.push(`get ${path}`);
      const found = files[path];
      return typeof found === 'number' ? Buffer.alloc(found) : found;
    },
    end: async () => (ended += 1),
  });
  return { session, asked, ended: () => ended };
}

describe('the server of the archives', () => {
  it('reads a file under its folder, with the account typed, and closes at once', async () => {
    const sound = Buffer.from('RIFF....WAVE');
    const fake = server({ '/archives/102/appel.wav': sound });
    expect(await new SftpArchive(place, 'secret', fake.session).read('102/appel.wav')).toEqual(sound);
    expect(fake.asked).toEqual(['connect sftp.exemple.fr:2222 legarec-lecture', 'stat /archives/102/appel.wav', 'get /archives/102/appel.wav']);
    expect(fake.ended()).toBe(1);
  });

  it('refuses a server whose key is not the one typed', async () => {
    const other = generateKeyPairSync('ed25519').publicKey.export({ type: 'spki', format: 'der' });
    const fake = server({ '/archives/a.wav': Buffer.from('x') }, other);
    await expect(new SftpArchive(place, 'secret', fake.session).read('a.wav')).rejects.toMatchObject({ code: 'UNREACHABLE' });
    expect(fake.asked.some((line) => line.startsWith('get'))).toBe(false);
    expect(fake.ended()).toBe(1);
  });

  it('says a file missing or too large by a code of its list, and never leaves its folder', async () => {
    const fake = server({ '/archives/long.wav': 26 * 1024 * 1024 });
    const archive = new SftpArchive(place, 'secret', fake.session);
    await expect(archive.read('absent.wav')).rejects.toBeInstanceOf(ArchiveError);
    await expect(archive.read('absent.wav')).rejects.toMatchObject({ code: 'MISSING' });
    await expect(archive.read('long.wav')).rejects.toMatchObject({ code: 'TOO_LARGE' });
    for (const path of ['../etc/passwd', '/etc/passwd', 'a/../../b.wav', 'a//b.wav', './a.wav', '']) {
      await expect(archive.read(path)).rejects.toMatchObject({ code: 'MISSING' });
      expect(isArchivePath(path)).toBe(false);
    }
    expect(fake.asked.filter((line) => line.includes('etc'))).toEqual([]);
  });

  it('is never opened outside production, whatever is set: a simulation, or nothing', async () => {
    const fake = server({ '/archives/a.wav': Buffer.from('x') });
    const before = { read: () => Promise.reject(new Error('before')), erase: () => Promise.resolve(false) };
    const options = { place: () => Promise.resolve(place), password: () => Promise.resolve('secret'), session: fake.session };
    expect(await recordingsFor('test', before, options).archived('a.wav')).toBeNull();
    expect(await recordingsFor('test', before, { ...options, simulated: { read: () => Promise.resolve(Buffer.from('silence')) } }).archived('a.wav')).toEqual(
      Buffer.from('silence'),
    );
    expect(fake.asked).toEqual([]);
    // In production, only with the server and its password.
    expect(await recordingsFor('production', before, { ...options, password: () => Promise.resolve(null) }).archived('a.wav')).toBeNull();
    expect(await recordingsFor('production', before, options).archived('a.wav')).toEqual(Buffer.from('x'));
  });
});

// The SFTP server on this machine (12/12/2026): its folder, given read only to the API, without network nor password.
describe('the folder of the archives', () => {
  const base = mkdtempSync(join(tmpdir(), 'legarec-archives-'));
  const folder = join(base, 'enregistrements');
  mkdirSync(join(folder, '102'), { recursive: true });
  writeFileSync(join(folder, '102', 'appel.wav'), 'son');
  writeFileSync(join(base, 'secret.txt'), 'hors du dossier');
  symlinkSync(join(base, 'secret.txt'), join(folder, 'lien.wav'));
  writeFileSync(join(folder, 'gros.wav'), '');
  truncateSync(join(folder, 'gros.wav'), ARCHIVED_MAX_BYTES + 1);

  it('reads a recording of the folder', async () => {
    expect(await new FolderArchive(folder).read('102/appel.wav')).toEqual(Buffer.from('son'));
  });

  it('reads a file named as 3CX names it (13/12/2026)', async () => {
    const name = "[Jean%20D'Exemple]_104-+33612345678_20261113083631(12).mp3";
    writeFileSync(join(folder, '102', name), 'appel');
    expect(isArchivePath(`102/${name}`)).toBe(true);
    expect(await new FolderArchive(folder).read(`102/${name}`)).toEqual(Buffer.from('appel'));
  });

  it('reads nothing out of it: a link, a parent, a folder, a missing file, one too large', async () => {
    const archive = new FolderArchive(folder);
    for (const path of ['lien.wav', '../secret.txt', '102', 'absent.wav', '/etc/passwd']) {
      await expect(archive.read(path)).rejects.toMatchObject({ code: 'MISSING' });
    }
    await expect(archive.read('gros.wav')).rejects.toMatchObject({ code: 'TOO_LARGE' });
  });

  it('says the folder is out of reach when it is not there', async () => {
    await expect(new FolderArchive(join(base, 'absent')).read('a.wav')).rejects.toBeInstanceOf(ArchiveError);
    await expect(new FolderArchive(join(base, 'absent')).read('a.wav')).rejects.toMatchObject({ code: 'UNREACHABLE' });
  });

  it('is read in production rather than the server set, and never outside production', async () => {
    const fake = server({ '/archives/102/appel.wav': Buffer.from('serveur') });
    const before = { read: () => Promise.reject(new Error('before')), erase: () => Promise.resolve(false) };
    const options = { folder, place: () => Promise.resolve(place), password: () => Promise.resolve('secret'), session: fake.session };
    expect(await recordingsFor('production', before, options).archived('102/appel.wav')).toEqual(Buffer.from('son'));
    expect(await recordingsFor('production', before, { folder, password: () => Promise.resolve(null) }).archived('102/appel.wav')).toEqual(Buffer.from('son'));
    expect(await recordingsFor('test', before, options).archived('102/appel.wav')).toBeNull();
    expect(fake.asked).toEqual([]);
  });
});
