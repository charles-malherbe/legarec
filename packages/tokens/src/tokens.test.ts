import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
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
it('gives a sheet every light colour the dark mode changes', () => {
  const declared = (css: string, selector: string) =>
    Object.fromEntries(
      css
        .split(`\n${selector} {`)
        .slice(1)
        .flatMap((rest) => [...rest.slice(0, rest.indexOf('}')).matchAll(/(--[\w-]+)\s*:\s*([^;]+);/gu)].map((found) => [found[1]!, found[2]!.trim()])),
    );
  const plain = (value: string | undefined) =>
    value
      ?.toLowerCase()
      .replace(/\s+/gu, '')
      .replace(/(\.\d*?)0+(?=\D|$)/gu, '$1');
  const [mockup, styles] = [
    read('./tokens.css')
      .replace(/:root\{/gu, ':root {')
      .replace(':root[data-theme="dark"]{', ':root[data-theme="dark"] {'),
    read('./styles.css'),
  ];
  const light = { ...declared(mockup, ':root'), ...declared(styles, ':root') };
  const dark = { ...declared(mockup, ':root[data-theme="dark"]'), ...declared(styles, ":root[data-theme='dark']") };
  const sheet = declared(styles, ":root[data-theme='dark'] [data-feuille]");
  expect(Object.keys(dark).length).toBeGreaterThan(40);
  for (const name of Object.keys(dark)) expect(plain(sheet[name] ?? dark[name]), name).toBe(plain(light[name]));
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
it('draws « Mode malvoyant » of 13/12/2026 before the page: the former « Aa » and the former preset never adjusted become it', () => {
  const draw = (kept: Record<string, string>) => {
    const drawn: Record<string, string> = {};
    const documentElement = { setAttribute: (name: string, value: string) => void (drawn[name] = value) };
    runInNewContext(read('./display-early.js'), {
      document: { documentElement },
      localStorage: { getItem: (key: string) => kept[key] ?? null },
      window: { matchMedia: () => ({ matches: false }) },
    });
    return drawn;
  };
  const preset = {
    'data-theme': 'light',
    'data-text-size': '130',
    'data-contrast': 'enhanced',
    'data-spacing': 'standard',
    'data-font': 'legible',
    'data-underline-links': 'true',
    'data-strong-focus': 'true',
    'data-icon-labels': 'true',
    'data-messages': 'persistent',
    'data-motion': 'reduced',
  };
  const former = {
    lowVision: true,
    textSize: 150,
    contrast: 'enhanced',
    spacing: 'airy',
    underlineLinks: true,
    strongFocus: true,
    iconLabels: true,
    messages: 'persistent',
  };
  expect(draw({ 'lg-login-a11y': 'true', 'lg-login-dark': 'true' })).toEqual(preset);
  expect(draw({ 'lg-display': JSON.stringify({ theme: 'light', display: former }) })).toEqual(preset);
  // The preset at 110 %, until 26/12/2026.
  const recent = { ...former, textSize: 110, spacing: 'standard', font: 'legible', motion: 'reduced' };
  expect(draw({ 'lg-display': JSON.stringify({ theme: 'light', display: recent }) })).toEqual(preset);
  // Each one keeps the theme chosen, and a display adjusted since stays as it is.
  expect(draw({ 'lg-display': JSON.stringify({ theme: 'dark', display: former }) })).toEqual({ ...preset, 'data-theme': 'dark' });
  expect(draw({ 'lg-display': JSON.stringify({ theme: 'light', display: { ...former, textSize: 140 } }) })).toMatchObject({
    'data-text-size': '140',
    'data-spacing': 'airy',
  });
  expect(draw({})).toEqual({ 'data-theme': 'light' });
});
it('follows the device before anything is chosen: its dark mode and its demand for contrast', () => {
  const early = read('./display-early.js');
  expect(early).toContain('(prefers-color-scheme: dark)');
  expect(early).toContain('(prefers-contrast: more)');
});
