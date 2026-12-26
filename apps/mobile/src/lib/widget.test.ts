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
  const counts = { reminders: 7, deposits: 2, calls: 24, emails: 12, sms: 3, litigation: 1 };
  it('is told numbers, and nothing more: not the deposits, for who does not decide on them', () => {
    showWidget(counts);
    showWidget({ ...counts, deposits: null });
    clearWidget();
    const { deposits: _, ...others } = counts;
    expect(phone.told).toEqual([['show', counts], ['show', others], ['clear']]);
  });
  it('never takes the application with it', () => {
    phone.broken = true;
    expect(() => showWidget(counts)).not.toThrow();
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
    const shared = (from: typeof light) => ({
      surface: from.surface,
      round: from['surface-3'],
      text: from.text,
      text_2: from['text-2'],
      text_3: from['text-3'],
      marine_text: from['marine-text'],
    });
    expect(colours('values')).toEqual({ ...shared(light), tile: light['surface-2'], or: light.or });
    expect(colours('values-night')).toEqual({ ...shared(dark), tile: dark['surface-3'] });
  });
});
