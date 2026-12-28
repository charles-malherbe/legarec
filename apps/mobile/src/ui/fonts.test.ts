import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import config from '../../app.config';
import { brandName, FAMILIES, WEIGHTS } from './fonts';

interface Declared {
  fontFamily: string;
  fontDefinitions: { path: string; weight: number }[];
}
const ROOT = 'apps/mobile';
const FILES = join(ROOT, 'assets/fonts');
const plugin = (config.plugins ?? []).find((entry) => Array.isArray(entry) && entry[0] === 'expo-font') as [
  string,
  { android: { fonts: Declared[] }; ios: { fonts: string[] } },
];
const declared = plugin[1].android.fonts;
const weightsOf = (family: string) => (declared.find((entry) => entry.fontFamily === family)?.fontDefinitions ?? []).map((definition) => definition.weight);
const sources = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(folder, entry.name)) : /\.tsx?$/u.test(entry.name) && !entry.name.includes('.test.') ? [join(folder, entry.name)] : [],
  );
const written = sources(join(ROOT, 'src')).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

describe('the fonts carried by the application', () => {
  it('declares the families the screens name, under the names of the web application', () => {
    expect(declared.map((entry) => entry.fontFamily).sort()).toEqual([FAMILIES.legible, 'Poppins', FAMILIES.roboto].sort());
    expect(brandName(24)).toMatchObject({ fontFamily: 'Poppins', fontWeight: '700' });
    expect(weightsOf('Poppins')).toEqual([700]);
    expect(weightsOf(FAMILIES.legible)).toEqual([400, 700]);
  });

  it('carries each declared file, in a format Android reads, and no file left aside', () => {
    const paths = declared.flatMap((entry) => entry.fontDefinitions.map((definition) => definition.path));
    for (const path of paths) expect(existsSync(join(ROOT, path)), path).toBe(true);
    expect(paths.map((path) => path.replace('./assets/fonts/', '')).sort()).toEqual(
      readdirSync(FILES)
        .filter((name) => name.endsWith('.ttf'))
        .sort(),
    );
    // TrueType: Android reads neither the woff nor the woff2 of the web application.
    for (const path of paths) expect(readFileSync(join(ROOT, path)).subarray(0, 4).toString('hex'), path).toBe('00010000');
    expect([...plugin[1].ios.fonts].sort()).toEqual([...paths].sort());
  });

  it('keeps the licence of each family beside its files', () => {
    for (const name of ['Roboto', 'Poppins', 'Atkinson-Hyperlegible'])
      expect(readFileSync(join(FILES, `LICENSE-${name}.txt`), 'utf8')).toContain('SIL Open Font License, Version 1.1');
  });

  it('has a file of Roboto for each weight a screen asks for', () => {
    const asked = new Set(
      written.flatMap(({ text }) =>
        [...text.matchAll(/fontWeight: [^,}]*/gu)].flatMap(([found]) => [...found.matchAll(/'(\d{3})'/gu)].map(([, weight]) => weight)),
      ),
    );
    expect([...asked].sort()).toEqual([...WEIGHTS].sort());
    expect(weightsOf(FAMILIES.roboto).map(String)).toEqual([...WEIGHTS]);
  });

  it('names a family wherever a text is drawn outside `Txt`', () => {
    // React Native has no default font: a text that names none is drawn in the font of the phone.
    const drawn = written.filter(({ text }) => /<Text(?:Input)?[\s>]/u.test(text));
    // A link inside a `Txt` takes its font.
    const inherited = ['features/help/Blocks.tsx'];
    const silent = drawn.filter(({ path, text }) => !/fontFamily/u.test(text) && !inherited.some((name) => path.endsWith(name)));
    expect(silent.map(({ path }) => path)).toEqual([]);
    expect(drawn.length).toBeGreaterThan(3);
  });
});
