import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

it('keeps tokens.css identical to the mockup reference', () => {
  expect(read('./tokens.css')).toBe(read('../../../maquette/tokens.css'));
});
it('loads no external font', () => {
  expect(read('./fonts.css')).not.toMatch(/https?:/);
});
it('sizes the text in rem, never under 12 px, and grows it from the root at each size of the panel', () => {
  const styles = read('./styles.css');
  const sizes = [...(styles.match(/:root \{([^}]*--fs-2xs[^}]*)\}/u)?.[1] ?? '').matchAll(/--fs-[\w-]+: ([\d.]+)rem;/gu)].map((found) => Number(found[1]));
  expect(sizes).toHaveLength(9);
  expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.75);
  for (const size of [110, 120, 130, 140, 150]) expect(styles).toContain(`:root[data-text-size='${size}'] {\n  font-size: ${size}%;`);
  // 125, 175 and 200 % until 13/12/2026 (request of the user): 150 % at most now.
  expect(styles).not.toMatch(/data-text-size='(?:125|175|200)'/u);
  // The single switch of the mockup is no longer read: each setting has its own attribute.
  expect(styles).not.toMatch(/data-a11y='malvoyant'\]/u);
});
it('styles each display setting of the panel', () => {
  const styles = read('./styles.css');
  for (const rule of [
    "data-contrast='enhanced'",
    "data-spacing='airy'",
    "data-font='legible'",
    "data-underline-links='true'",
    "data-strong-focus='true'",
    "data-icon-labels='true'",
    "data-motion='reduced'",
  ])
    expect(styles).toContain(rule);
  expect(read('./fonts.css')).toContain("font-family: 'Atkinson Hyperlegible'");
});
it('loads the display kept on the device from a file of the page, as the CSP refuses inline scripts', () => {
  expect(read('./vite-display.ts')).toMatch(/src: `\/\$\{FILE\}`/u);
  expect(read('./display-early.js')).not.toMatch(/https?:|eval|innerHTML/u);
});
it('draws the high contrast without tint nor shadow, and the states in forced colours with the system colours', () => {
  const styles = read('./styles.css');
  const high = styles.match(/:root\[data-contrast='high'\] \{([^}]*)\}/u)?.[1] ?? '';
  expect(high).toContain('--text-3: #000000;');
  expect(high).toContain('--surface-2: #ffffff;');
  expect(high).toContain('--shadow-md: none;');
  expect(styles).toContain(":root[data-contrast='high'][data-theme='dark']");
  const forced = styles.slice(styles.indexOf('@media (forced-colors: active)'));
  for (const rule of ["[aria-current='page']", "[aria-pressed='true']", "[role='switch']", 'Highlight', 'CanvasText']) expect(forced).toContain(rule);
});
it('follows the device before anything is chosen: its dark mode and its demand for contrast', () => {
  const early = read('./display-early.js');
  expect(early).toContain('(prefers-color-scheme: dark)');
  expect(early).toContain('(prefers-contrast: more)');
});
