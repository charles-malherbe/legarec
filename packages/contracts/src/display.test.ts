import { describe, expect, it } from 'vitest';
import { displayOf, displaySettings, LOW_VISION_PRESET, presetChanges, STANDARD_DISPLAY } from './display';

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
  it('refuses a size or a value it does not know', () => {
    expect(displaySettings.safeParse({ ...STANDARD_DISPLAY, textSize: 300 }).success).toBe(false);
    expect(displaySettings.safeParse({ ...STANDARD_DISPLAY, contrast: 'pink' }).success).toBe(false);
  });
  it('completes what was kept with the standard, and drops what it no longer knows', () => {
    expect(displayOf({})).toEqual(STANDARD_DISPLAY);
    expect(displayOf(null)).toEqual(STANDARD_DISPLAY);
    expect(displayOf({ textSize: 175, contrast: 'pink', other: 1 })).toEqual({ ...STANDARD_DISPLAY, textSize: 175 });
    expect(displayOf(LOW_VISION_PRESET)).toEqual(LOW_VISION_PRESET);
  });
  it('counts the settings changed since the preset, only while it is on', () => {
    expect(presetChanges(LOW_VISION_PRESET)).toBe(0);
    expect(presetChanges({ ...LOW_VISION_PRESET, textSize: 200, font: 'legible' })).toBe(2);
    expect(presetChanges({ ...STANDARD_DISPLAY, textSize: 200 })).toBe(0);
  });
});
