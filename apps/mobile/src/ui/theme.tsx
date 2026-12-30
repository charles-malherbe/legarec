import type { Session } from '@legarec/contracts';
import { createContext, use, type ReactNode } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import { PALETTES, type Color } from './colors';
import { FAMILIES } from './fonts';

type Mode = 'light' | 'dark';
const Theme = createContext<Mode>('light');
const Family = createContext<string>(FAMILIES.roboto);
interface Chosen {
  choice?: Session['preferences']['theme'];
  font?: Session['preferences']['display']['font'];
  children: ReactNode;
}
/** The theme and the font of the account once signed in; the phone's theme and Roboto before. */
export function ThemeProvider({ choice = 'system', font = 'roboto', children }: Chosen) {
  const phone = useColorScheme() === 'dark' ? 'dark' : 'light';
  return (
    <Theme value={choice === 'system' ? phone : choice}>
      <Family value={FAMILIES[font]}>{children}</Family>
    </Theme>
  );
}
export const useMode = () => use(Theme);
/** The font of every text: React Native has no default one to set, each text names it. */
export const useFamily = () => use(Family);
/** The letters of the phone are enlarged enough for what stands side by side to go one under the other. */
export const useBigText = () => useWindowDimensions().fontScale > 1.3;
export const useColors = (): Record<Color, string> => PALETTES[use(Theme)];

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'teal' | 'marine';
export const toneColors = (tone: Tone): { bg: Color; fg: Color } =>
  tone === 'neutral' ? { bg: 'surface-3', fg: 'text-2' } : tone === 'marine' ? { bg: 'bleu-pale', fg: 'marine-text' } : { bg: `${tone}-bg`, fg: `${tone}-fg` };
