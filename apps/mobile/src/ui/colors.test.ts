import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTES } from './colors';

const css = readFileSync('packages/tokens/src/tokens.css', 'utf8');
const block = (start: string) => {
  const from = css.indexOf(start);
  return Object.fromEntries([...css.slice(from, css.indexOf('\n}', from)).matchAll(/--([\w-]+):(#[0-9A-F]{6});/gu)].map(([, name, value]) => [name, value]));
};
const light = block(':root{');
const dark = { ...light, ...block(':root[data-theme="dark"]{') };

describe('colours of the application', () => {
  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('are those of the tokens: %s', (name, tokens) => {
    const palette = PALETTES[name];
    expect(palette).toEqual(Object.fromEntries(Object.keys(palette).map((key) => [key, tokens[key]])));
  });
});
