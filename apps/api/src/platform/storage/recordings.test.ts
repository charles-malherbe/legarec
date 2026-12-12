import { generateKeyPairSync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ArchiveError, fingerprintOf, isArchivePath, recordingsFor, SftpArchive, type ArchivePlace, type SftpSession } from './recordings';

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
