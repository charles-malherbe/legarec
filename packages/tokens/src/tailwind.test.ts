import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// From the root of the repository, where the tests run.
const css = readFileSync(join(process.cwd(), 'packages/tokens/src/tailwind.css'), 'utf8');
const theme = css.slice(css.indexOf('@theme inline {'), css.lastIndexOf('}'));
const values = [...theme.matchAll(/^\s*(--[\w-]+(?:-\*)?):\s*([^;]+);/gmu)].map(([, name, value]) => ({ name: name!, value: value!.trim() }));

describe('the theme of Tailwind (19/12/2026)', () => {
  it('clears the default palette first, so that no grey of shadcn ever shows', () => {
    expect(values[0]).toEqual({ name: '--color-*', value: 'initial' });
  });

  it('takes every value from tokens.css, nothing written by hand', () => {
    const own = values.slice(1).filter(({ name }) => name !== '--color-black');
    expect(own.length).toBeGreaterThan(50);
    for (const { name, value } of own) expect(value, name).toMatch(/^var\(--[\w-]+\)$/u);
  });

  it('names a variable that tokens.css or styles.css defines', () => {
    const defined =
      readFileSync(join(process.cwd(), 'packages/tokens/src/tokens.css'), 'utf8') + readFileSync(join(process.cwd(), 'packages/tokens/src/styles.css'), 'utf8');
    for (const { name, value } of values.slice(1)) {
      const used = /^var\((--[\w-]+)\)$/u.exec(value)?.[1];
      if (used) expect(defined, `${name} → ${used}`).toContain(`${used}:`);
    }
  });

  it('resets the page with the preflight of Tailwind in a layer, and scans packages/ui alone', () => {
    expect(css).toMatch(/@import ['"]tailwindcss\/preflight\.css['"] layer\(base\);/u);
    expect(css).toMatch(/@source ['"]\.\.\/\.\.\/ui\/src['"];/u);
  });
});
