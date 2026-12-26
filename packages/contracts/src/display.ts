import { z } from 'zod';

/**
 * Display settings of one person (docs/propositions/malvoyants.md, DECISIONS.md, 28/11/2026). In the profile for the
 * espace and the creditors' portal, on the device for the payment portal and the sign-in pages. They may tell that
 * someone sees badly: nobody else reads them, in the API as in the database.
 */
/** From 100 to 150 %, by 10 (13/12/2026, request of the user; 125, 175 and 200 before, read as `textSizeOf` says). */
export const TEXT_SIZES = [100, 110, 120, 130, 140, 150] as const;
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
/**
 * One click on « Mode malvoyant », as the user listed it on 13/12/2026 (« Clair, 110%, Renforcé, Standard, Très lisible,
 * Liens soulignés, Focus renforcé, Icones avec libellé, Persistants, Réduites »): the light theme (`LOW_VISION_THEME`),
 * enhanced contrast, standard spacing, the very legible font, every marker, persistent messages, reduced animations. The
 * text at 130 % since 26/12/2026 (« mode malvoyant (gros alphabet) »): what is read is 18 px, and tables stay tables.
 */
export const LOW_VISION_PRESET: DisplaySettings = {
  lowVision: true,
  textSize: 130,
  contrast: 'enhanced',
  spacing: 'standard',
  font: 'legible',
  underlineLinks: true,
  strongFocus: true,
  iconLabels: true,
  messages: 'persistent',
  motion: 'reduced',
};
/** The theme « Mode malvoyant » sets: « Clair ». Turning the mode off keeps the theme as it is. */
export const LOW_VISION_THEME: ThemeChoice = 'light';
/** The presets of before: 150 %, airy spacing, standard font until 13/12/2026; 110 % until 26/12/2026. A display still equal to one is the preset now. */
const FORMER_LOW_VISION_PRESETS: DisplaySettings[] = [
  { ...LOW_VISION_PRESET, textSize: 150, spacing: 'airy', font: 'roboto', motion: 'device' },
  { ...LOW_VISION_PRESET, textSize: 110 },
];
const KEYS = Object.keys(STANDARD_DISPLAY) as (keyof DisplaySettings)[];
const same = (one: DisplaySettings, other: DisplaySettings) => KEYS.every((key) => one[key] === other[key]);

/**
 * The settings changed since the preset was applied, for « Mode malvoyant · 2 réglages modifiés »; the theme counts too
 * when it is given.
 */
export function presetChanges(display: DisplaySettings, theme?: ThemeChoice): number {
  if (!display.lowVision) return 0;
  return KEYS.filter((key) => display[key] !== LOW_VISION_PRESET[key]).length + (theme !== undefined && theme !== LOW_VISION_THEME ? 1 : 0);
}

/** What was kept, completed: a setting missing, or no longer known, is the standard one. */
/** A size kept before 13/12/2026, or typed by hand, as the nearest one offered: 125 → 130, 175 and 200 → 150. */
export function textSizeOf(value: unknown): DisplaySettings['textSize'] | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 100) return undefined;
  return Math.min(150, Math.round(value / 10) * 10) as DisplaySettings['textSize'];
}

export function displayOf(saved: unknown): DisplaySettings {
  const kept = typeof saved === 'object' && saved !== null ? (saved as Record<string, unknown>) : {};
  const display = Object.fromEntries(
    KEYS.map((key) => {
      const value = displaySettings.shape[key].safeParse(key === 'textSize' ? (textSizeOf(kept[key]) ?? kept[key]) : kept[key]);
      return [key, value.success ? value.data : STANDARD_DISPLAY[key]];
    }),
  ) as DisplaySettings;
  // A former preset, never adjusted since, is the preset of today.
  return FORMER_LOW_VISION_PRESETS.some((former) => same(display, former)) ? LOW_VISION_PRESET : display;
}
