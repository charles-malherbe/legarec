import type { DisplaySettings } from '@legarec/contracts';
import type { TextStyle } from 'react-native';

/**
 * The fonts carried by the application (`assets/fonts`, declared in `app.config.ts`), under the names the web application
 * gives them (DECISIONS.md, 28/12/2026). Without them a phone draws its own: Roboto on most, the font of the maker on
 * others, San Francisco on an iPhone. `legible` is « Très lisible » in the preferences of the account: Atkinson
 * Hyperlegible, which tells I, l and 1, O and 0 apart. It has two weights: a 600 is drawn bold, as in a browser.
 */
export const FAMILIES: Record<DisplaySettings['font'], string> = { roboto: 'Roboto', legible: 'Atkinson Hyperlegible' };

/** The weights asked for in the application: each has its file for Roboto (`fonts.test.ts`). */
export const WEIGHTS = ['400', '500', '600', '700', '900'] as const;

/** Poppins Bold, only for the name of the firm under the emblem, with the tracking of the media kit (0.1017 em). */
export const brandName = (fontSize: number): TextStyle => ({ fontFamily: 'Poppins', fontWeight: '700', fontSize, letterSpacing: fontSize * 0.1017 });
