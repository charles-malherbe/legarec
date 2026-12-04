import { z } from 'zod';

/**
 * Display settings of one person (docs/propositions/malvoyants.md, DECISIONS.md, 28/11/2026). In the profile for the
 * espace and the creditors' portal, on the device for the payment portal and the sign-in pages. They may tell that
 * someone sees badly: nobody else reads them, in the API as in the database.
 */
export const TEXT_SIZES = [100, 125, 150, 175, 200] as const;
export const themeChoice = z.enum(['light', 'dark', 'system']);
export type ThemeChoice = z.infer<typeof themeChoice>;
export const displaySettings = z.strictObject({
  /** The « Mode malvoyant » switch: its preset applied, perhaps adjusted since. */
  lowVision: z.boolean(),
  /** In % of the size chosen in the browser, which it adds to. */
  textSize: z.literal(TEXT_SIZES),
  contrast: z.enum(['standard', 'enhanced', 'high']),
  spacing: z.enum(['standard', 'airy']),
  /** `legible`: Atkinson Hyperlegible, which tells I, l and 1, O and 0 apart. */
  font: z.enum(['roboto', 'legible']),
  underlineLinks: z.boolean(),
  strongFocus: z.boolean(),
  /** The label next to each button that only has an icon. */
  iconLabels: z.boolean(),
  /** `persistent`: a message stays until it is closed. */
  messages: z.enum(['normal', 'persistent']),
  /** `reduced`: no animation, whatever the device asks. */
  motion: z.enum(['device', 'reduced']),
});
export type DisplaySettings = z.infer<typeof displaySettings>;

export const STANDARD_DISPLAY: DisplaySettings = {
  lowVision: false,
  textSize: 100,
  contrast: 'standard',
  spacing: 'standard',
  font: 'roboto',
  underlineLinks: false,
  strongFocus: false,
  iconLabels: false,
  messages: 'normal',
  motion: 'device',
};
/** One click on « Mode malvoyant »: text at 150 %, enhanced contrast, airy spacing, every marker, persistent messages. */
export const LOW_VISION_PRESET: DisplaySettings = {
  lowVision: true,
  textSize: 150,
  contrast: 'enhanced',
  spacing: 'airy',
  font: 'roboto',
  underlineLinks: true,
  strongFocus: true,
  iconLabels: true,
  messages: 'persistent',
  motion: 'device',
};
const KEYS = Object.keys(STANDARD_DISPLAY) as (keyof DisplaySettings)[];

/** The settings changed since the preset was applied, for « Mode malvoyant · 2 réglages modifiés ». */
export function presetChanges(display: DisplaySettings): number {
  return display.lowVision ? KEYS.filter((key) => display[key] !== LOW_VISION_PRESET[key]).length : 0;
}

/** What was kept, completed: a setting missing, or no longer known, is the standard one. */
export function displayOf(saved: unknown): DisplaySettings {
  const kept = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
  return Object.fromEntries(
    KEYS.map((key) => {
      const value = displaySettings.shape[key].safeParse(kept[key]);
      return [key, value.success ? value.data : STANDARD_DISPLAY[key]];
    }),
  ) as DisplaySettings;
}
