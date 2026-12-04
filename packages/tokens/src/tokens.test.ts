import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('keeps tokens.css identical to the mockup reference', () => {
  expect(read('./tokens.css')).toBe(read('../../../maquette/tokens.css'));
});
it('loads no external font', () => {
  expect(read('./fonts.css')).not.toMatch(/https?:/);
});
it('sizes the text in rem, never under 12 px, in the standard display as in low-vision mode', () => {
  const styles = read('./styles.css');
  for (const block of [/:root \{([^}]*--fs-2xs[^}]*)\}/u, /:root\[data-a11y='malvoyant'\] \{([^}]*)\}/u]) {
    const sizes = [...(styles.match(block)?.[1] ?? '').matchAll(/--fs-[\w-]+: ([\d.]+)rem;/gu)].map((found) => Number(found[1]));
    expect(sizes).toHaveLength(9);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.75);
  }
});
it('loads the display kept on the device from a file of the page, as the CSP refuses inline scripts', () => {
  expect(read('./vite-display.ts')).toMatch(/src: `\/\$\{FILE\}`/u);
  expect(read('./display-early.js')).not.toMatch(/https?:|eval|innerHTML/u);
});
