import { afterEach, describe, expect, it } from 'vitest';
import { redirectSystemPath } from '../app/+native-intent';
import { ask, takeAsked } from './asked';
import { accepted, handedFiles, typeOf } from './handed';
import { withoutMetadata } from './photo';

afterEach(() => void takeAsked());
describe('what comes from outside', () => {
  it('opens the pages of the shortcuts, and keeps them for a session that is still closed', () => {
    for (const page of ['recherche', 'relances', 'appels', 'documents/ajouter'])
      expect(redirectSystemPath({ path: `legarec://${page}`, initial: true })).toBe(`/${page}`);
    expect(takeAsked()).toBe('/documents/ajouter');
    expect(takeAsked()).toBeNull();
  });
  it('forgets a page asked too long ago, and never returns to home for nothing', () => {
    ask('/relances', 0);
    expect(takeAsked(5 * 60 * 1000)).toBeNull();
    ask('/');
    expect(takeAsked()).toBeNull();
  });
  it('leaves the page in front in place when a file is handed over', () => {
    expect(redirectSystemPath({ path: 'legarec-demo://expo-sharing', initial: false })).toBeNull();
    expect(redirectSystemPath({ path: 'legarec-demo://expo-sharing', initial: true })).toBe('/');
  });
  it('takes files only: no address to fetch, no text, no path into this application', () => {
    const file = { value: 'content://com.android.providers.downloads.documents/document/12', mimeType: 'application/pdf' };
    const others = ['https://exemple.fr/a.pdf', 'Bonjour', 'file:///data/data/fr.legarec.espace/files/x', 'content://fr.legarec.espace.SharingFileProvider/x'];
    expect(handedFiles([file, ...others.map((value) => ({ value }))])).toEqual([file]);
  });
  it('accepts what a case accepts', () => {
    expect(typeOf('image/JPG')).toBe('image/jpeg');
    expect(accepted({ type: 'application/pdf', size: 1200 })).toBe(true);
    expect(accepted({ type: 'application/zip', size: 1200 })).toBe(false);
    expect(accepted({ type: 'image/png', size: 11 * 1024 * 1024 })).toBe(false);
    expect(accepted({ type: 'image/png', size: 0 })).toBe(false);
  });
});

describe('a photograph', () => {
  const segment = (marker: number, ...data: number[]) => [0xff, marker, 0, data.length + 2, ...data];
  it('loses its place, its device and its time, and keeps its image', () => {
    const [app0, exif, table] = [segment(0xe0, 1, 2), segment(0xe1, 71, 80, 83), segment(0xdb, 9, 9)];
    const image = [...segment(0xda, 1), 5, 6, 0xff, 0xd9];
    const bytes = Uint8Array.from([0xff, 0xd8, ...app0, ...exif, ...table, ...image]);
    expect([...withoutMetadata(bytes)]).toEqual([0xff, 0xd8, ...app0, ...table, ...image]);
  });
  it('is left alone when it is not a JPEG, or is cut short', () => {
    const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47]);
    expect(withoutMetadata(png)).toBe(png);
    const cut = Uint8Array.from([0xff, 0xd8, 0xff, 0xe1, 0x20, 0, 1]);
    expect(withoutMetadata(cut)).toBe(cut);
  });
});
