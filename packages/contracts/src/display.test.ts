import { describe, expect, it } from 'vitest';
import { displayOf, displaySettings, LOW_VISION_PRESET, presetChanges, STANDARD_DISPLAY, TEXT_SIZES, textSizeOf } from './display';

describe('display settings', () => {
  it('holds the standard and the preset of « Mode malvoyant », text at 150 %', () => {
    expect(displaySettings.parse(STANDARD_DISPLAY)).toEqual(STANDARD_DISPLAY);
    expect(displaySettings.parse(LOW_VISION_PRESET)).toMatchObject({
      lowVision: true,
      textSize: 150,
      contrast: 'enhanced',
      spacing: 'airy',
      messages: 'persistent',
    });
  });
  it('offers 100 to 150 %, by 10, and refuses a size or a value it does not know', () => {
    expect(TEXT_SIZES).toEqual([100, 110, 120, 130, 140, 150]);
    for (const textSize of [125, 175, 200, 300]) expect(displaySettings.safeParse({ ...STANDARD_DISPLAY, textSize }).success).toBe(false);
    expect(displaySettings.safeParse({ ...STANDARD_DISPLAY, contrast: 'pink' }).success).toBe(false);
  });
  it('completes what was kept with the standard, and drops what it no longer knows', () => {
    expect(displayOf({})).toEqual(STANDARD_DISPLAY);
    expect(displayOf(null)).toEqual(STANDARD_DISPLAY);
    expect(displayOf({ textSize: 140, contrast: 'pink', other: 1 })).toEqual({ ...STANDARD_DISPLAY, textSize: 140 });
    expect(displayOf(LOW_VISION_PRESET)).toEqual(LOW_VISION_PRESET);
  });
  it('reads a size kept before 13/12/2026 as the nearest one offered', () => {
    expect([125, 175, 200].map((size) => displayOf({ textSize: size }).textSize)).toEqual([130, 150, 150]);
    expect([100, 110, 140, 150].map(textSizeOf)).toEqual([100, 110, 140, 150]);
    expect([undefined, '150', 90, Number.NaN].map(textSizeOf)).toEqual([undefined, undefined, undefined, undefined]);
    expect(displayOf({ textSize: 90 }).textSize).toBe(100);
  });
  it('counts the settings changed since the preset, only while it is on', () => {
    expect(presetChanges(LOW_VISION_PRESET)).toBe(0);
    expect(presetChanges({ ...LOW_VISION_PRESET, textSize: 130, font: 'legible' })).toBe(2);
    expect(presetChanges({ ...STANDARD_DISPLAY, textSize: 130 })).toBe(0);
  });
});

describe('the amounts of the statistics (05/12/2026)', () => {
  it('lose their cents, rounded to the euro, wherever they are in the text', async () => {
    const { wholeEuros } = await import('./money');
    const nbsp = (text: string) => text.replace(/[\u00A0\u202F]/gu, ' ');
    expect(nbsp(wholeEuros('1 250.50 €'))).toBe('1 251 €');
    expect(nbsp(wholeEuros('dont 12 345.49 € ce mois-ci'))).toBe('dont 12 345 € ce mois-ci');
    expect(nbsp(wholeEuros('48 200 €'))).toBe('48 200 €');
    expect(wholeEuros('58 %')).toBe('58 %');
    expect(wholeEuros('10,15 %')).toBe('10,15 %');
  });
  it('read an amount written with a decimal comma before 13/12/2026 too', async () => {
    const { wholeEuros } = await import('./money');
    const nbsp = (text: string) => text.replace(/[\u00A0\u202F]/gu, ' ');
    expect(nbsp(wholeEuros('1 250,50 €'))).toBe('1 251 €');
    expect(nbsp(wholeEuros('dont 12 345,49 € ce mois-ci'))).toBe('dont 12 345 € ce mois-ci');
  });
});
