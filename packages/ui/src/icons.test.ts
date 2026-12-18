import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ICON_FAMILIES, ICONS, type IconName } from './icons';

const ROOT = resolve(__dirname, '../../..');
// Contracts count too: some icons are named by the API (the dashboard cards).
const SOURCES = ['apps/espace/src', 'apps/partenaires/src', 'apps/paiement/src', 'packages/ui/src', 'packages/contracts/src'];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
}
const sources = SOURCES.flatMap((dir) => files(join(ROOT, dir))).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

describe('icon library', () => {
  const names = Object.keys(ICONS) as IconName[];

  it('files every icon in exactly one family', () => {
    const filed = ICON_FAMILIES.flatMap((family) => family.icons);
    expect([...filed].sort()).toEqual([...names].sort());
  });

  it('keeps no icon that no screen uses', () => {
    const code = sources
      .filter(({ path }) => !path.endsWith('icons.ts') && !path.includes('features/library'))
      .map(({ text }) => text)
      .join('\n');
    const unused = names.filter((name) => !code.includes(`'${name}'`) && !code.includes(`"${name}"`));
    expect(unused).toEqual([]);
  });

  it('draws icons only through Icone (the logo and the emblem excepted)', () => {
    const allowed = ['Icone.tsx', 'Logo.tsx', 'Embleme.tsx'];
    const drawn = sources
      .filter(({ path, text }) => /<svg[\s>]/.test(text) && !allowed.some((name) => path.endsWith(`/${name}`)))
      .map(({ path }) => relative(ROOT, path));
    expect(drawn).toEqual([]);
  });

  it('never draws a payment card: cheque and transfer only', () => {
    expect(names).not.toContain('card' as IconName);
  });
});
