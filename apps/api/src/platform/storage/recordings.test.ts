import { mkdtempSync, mkdirSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ARCHIVED_MAX_BYTES, ArchiveError, FolderArchive, isArchivePath, recordingsFor } from './recordings';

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

  it('is read in production only, never outside production, and nothing without it (13/12/2026: no other server)', async () => {
    const before = { read: () => Promise.reject(new Error('before')), erase: () => Promise.resolve(false) };
    expect(await recordingsFor('production', before, { folder }).archived('102/appel.wav')).toEqual(Buffer.from('son'));
    expect(await recordingsFor('production', before, {}).archived('102/appel.wav')).toBeNull();
    expect(await recordingsFor('test', before, { folder }).archived('102/appel.wav')).toBeNull();
    const silence = { read: () => Promise.resolve(Buffer.from('silence')) };
    expect(await recordingsFor('test', before, { folder, simulated: silence }).archived('102/appel.wav')).toEqual(Buffer.from('silence'));
  });
});
