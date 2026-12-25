import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PALETTES } from '../ui/colors';

const phone = vi.hoisted(() => ({ told: [] as unknown[][], broken: false }));
vi.mock('expo', () => ({
  requireOptionalNativeModule: () => {
    const says =
      (name: string) =>
      (...values: unknown[]) => {
        if (phone.broken) throw new Error('No widget');
        phone.told.push([name, ...values]);
        return true;
      };
    return { show: says('show'), clear: says('clear'), canAdd: says('canAdd'), add: says('add') };
  },
}));
const { addWidget, canAddWidget, clearWidget, showWidget } = await import('./widget');

describe('the widget of the home screen', () => {
  beforeEach(() => {
    phone.told = [];
    phone.broken = false;
  });
  it('is told two numbers, and nothing more', () => {
    showWidget(7, 2);
    showWidget(0, null);
    clearWidget();
    expect(phone.told).toEqual([['show', 7, 2], ['show', 0, null], ['clear']]);
  });
  it('never takes the application with it', () => {
    phone.broken = true;
    expect(() => showWidget(7, 2)).not.toThrow();
    expect(() => clearWidget()).not.toThrow();
    expect([canAddWidget(), addWidget()]).toEqual([false, false]);
  });
  it('has the colours of the tokens, light and dark', () => {
    const colours = (folder: string) =>
      Object.fromEntries(
        [
          ...readFileSync(`apps/mobile/modules/legarec-widget/android/src/main/res/${folder}/legarec_widget.xml`, 'utf8').matchAll(
            /<color name="legarec_widget_(\w+)">(#[0-9A-F]{6})</gu,
          ),
        ].map(([, name, value]) => [name, value]),
      );
    const { light, dark } = PALETTES;
    expect(colours('values')).toEqual({ nuit: light.nuit, marine: light.marine, or: light.or });
    expect(colours('values-night')).toEqual({ nuit: dark.nuit, marine: dark['bleu-pale'] });
  });
});
