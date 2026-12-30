import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PALETTES, type Color } from './colors';

const css = readFileSync('packages/tokens/src/tokens.css', 'utf8');
const block = (start: string) => {
  const from = css.indexOf(start);
  return Object.fromEntries([...css.slice(from, css.indexOf('\n}', from)).matchAll(/--([\w-]+):(#[0-9A-F]{6});/gu)].map(([, name, value]) => [name, value]));
};
const light = block(':root{');
const dark = { ...light, ...block(':root[data-theme="dark"]{') };

const luminance = (hex: string) => {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5]
    .map((at) => Number.parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};
const contrast = (one: string, other: string) => {
  const [dim = 0, bright = 0] = [luminance(one), luminance(other)].sort((a, b) => a - b);
  return (bright + 0.05) / (dim + 0.05);
};
const TONES = ['success', 'warning', 'danger', 'info', 'violet', 'teal'] as const;
/** What is written, and on what. */
const WRITTEN: [Color, Color][] = [
  ...(['text', 'text-2', 'text-3', 'marine-text'] as const).flatMap((ink) =>
    (['surface', 'surface-2', 'surface-3', 'bleu-pale'] as const).map((ground): [Color, Color] => [ink, ground]),
  ),
  ...TONES.flatMap((tone) => ([`${tone}-bg`, 'surface', 'surface-2'] as const).map((ground): [Color, Color] => [`${tone}-fg`, ground])),
  ['on-primary', 'marine'],
  ['on-primary', 'nuit'],
];

describe('colours of the application', () => {
  it.each(['light', 'dark'] as const)('can be read, every text on every ground it has: %s', (name) => {
    const palette = PALETTES[name];
    expect(WRITTEN.filter(([ink, ground]) => contrast(palette[ink], palette[ground]) < 4.5)).toEqual([]);
  });

  it.each([
    ['light', light],
    ['dark', dark],
  ] as const)('are those of the tokens: %s', (name, tokens) => {
    const palette = PALETTES[name];
    expect(palette).toEqual(Object.fromEntries(Object.keys(palette).map((key) => [key, tokens[key]])));
  });
});
