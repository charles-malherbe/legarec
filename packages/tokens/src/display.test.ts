import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { applyDisplay, type DisplayAttributes } from './display';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const display: DisplayAttributes = {
  lowVision: false,
  textSize: 100,
  contrast: 'standard',
  spacing: 'standard',
  font: 'standard',
  underlineLinks: false,
  strongFocus: false,
  iconLabels: false,
  messages: 'standard',
  motion: 'standard',
};
afterEach(() => vi.unstubAllGlobals());

/** « Automatique partout » (28/12/2026): a page on « Système » follows the device, also when it changes later. */
it('follows the device while the page is open, on « Système » only, with one listener for the page', () => {
  const listeners: ((now: { matches: boolean }) => void)[] = [];
  const device = { matches: false, addEventListener: (_: string, listener: (now: { matches: boolean }) => void) => void listeners.push(listener) };
  vi.stubGlobal('matchMedia', () => device);
  const theme = () => document.documentElement.dataset.theme;
  const turn = (dark: boolean) => {
    device.matches = dark;
    for (const listener of listeners) listener({ matches: dark });
  };
  applyDisplay('system', display);
  expect(theme()).toBe('light');
  turn(true);
  expect(theme()).toBe('dark');
  turn(false);
  expect(theme()).toBe('light');
  // « Sombre » and « Clair » are choices: the device no longer decides.
  applyDisplay('dark', display);
  turn(false);
  expect(theme()).toBe('dark');
  applyDisplay('light', display);
  turn(true);
  expect(theme()).toBe('light');
  // Back on « Système »: what the device shows now, then each of its changes.
  applyDisplay('system', display);
  expect(theme()).toBe('dark');
  turn(false);
  expect(theme()).toBe('light');
  expect(listeners).toHaveLength(1);
});

/**
 * Digits that are no phone number (RCS, SIREN, IBAN): the 3CX extension of the browser draws them as links, and phones
 * take them for a number to call (28/12/2026, request of the user).
 */
it('draws no link on digits that are not one: the wrapper of the 3CX extension, and the detection of phones', () => {
  const rule = read('./styles.css').match(/\ntcxspan \{([^}]*)\}/u)?.[1] ?? '';
  for (const line of ['color: inherit !important;', 'text-decoration: none !important;', 'cursor: inherit !important;', 'pointer-events: none !important;'])
    expect(rule).toContain(line);
  for (const portal of ['espace', 'partenaires', 'paiement'])
    expect(read(`../../../apps/${portal}/index.html`)).toContain('<meta name="format-detection" content="telephone=no" />');
});
