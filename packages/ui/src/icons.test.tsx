import { MantineProvider } from '@mantine/core';
import { render } from '@testing-library/react';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { firmGroups, technicalGroups } from '@legarec/contracts';
import { ICON_FAMILIES, ICONS, isIconName, type IconName } from './icons';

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

  it('draws no SVG of its own: icons are Tabler, through Icone (the logo excepted)', () => {
    const allowed = ['Logo.tsx'];
    const drawn = sources
      .filter(({ path, text }) => /<svg[\s>]/.test(text) && !allowed.some((name) => path.endsWith(`/${name}`)))
      .map(({ path }) => relative(ROOT, path));
    expect(drawn).toEqual([]);
  });

  it('never draws a payment card: cheque and transfer only', () => {
    expect(names).not.toContain('card' as IconName);
  });
});

describe('icons named by data', () => {
  it('knows every icon the settings catalogue names (the API sends them)', () => {
    const named = [...firmGroups(), ...technicalGroups()].flatMap((group) => group.items.map((item) => item.icon));
    expect(named.length).toBeGreaterThan(0);
    expect(named.filter((name) => !isIconName(name))).toEqual([]);
  });
});

describe('Icone and Bouton (Tabler only, 18/12/2026)', () => {
  it('draws every icon of the catalogue with Tabler, hidden from assistive technologies', () => {
    for (const name of Object.keys(ICONS) as IconName[]) {
      const { container, unmount } = render(<Icone icon={name} />);
      const svg = container.querySelector('svg');
      expect(svg?.classList.contains('tabler-icon'), name).toBe(true);
      expect(svg?.getAttribute('data-icone')).toBe(name);
      expect(svg?.getAttribute('aria-hidden')).toBe('true');
      expect(svg?.hasAttribute('role')).toBe(false);
      unmount();
    }
  });

  it('makes a named icon an image, never hidden', () => {
    const { container } = render(<Icone icon="lrar" label="Lettre recommandée" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('role')).toBe('img');
    expect(svg?.getAttribute('aria-label')).toBe('Lettre recommandée');
    expect(svg?.hasAttribute('aria-hidden')).toBe(false);
  });

  it('refuses a name missing from the catalogue', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => render(<Icone icon={'card' as IconName} />)).toThrow('Icône inconnue du catalogue : « card ».');
  });

  it('refuses an icon-only button without a name', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      render(
        <MantineProvider>
          <Bouton label="  " icon="trash" iconOnly />
        </MantineProvider>,
      ),
    ).toThrow(/libellé/u);
    const { getByRole } = render(
      <MantineProvider>
        <Bouton label="Supprimer" icon="trash" iconOnly />
      </MantineProvider>,
    );
    expect(getByRole('button', { name: 'Supprimer' })).toBeTruthy();
  });
});
