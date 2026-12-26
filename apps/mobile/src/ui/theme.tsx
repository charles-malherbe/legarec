import type { Session } from '@legarec/contracts';
import { createContext, use, type ReactNode } from 'react';
import { useColorScheme, useWindowDimensions } from 'react-native';
import { PALETTES, type Color } from './colors';

type Mode = 'light' | 'dark';
const Theme = createContext<Mode>('light');
/** The theme of the account once signed in, the phone's before. */
export function ThemeProvider({ choice = 'system', children }: { choice?: Session['preferences']['theme']; children: ReactNode }) {
  const phone = useColorScheme() === 'dark' ? 'dark' : 'light';
  return <Theme value={choice === 'system' ? phone : choice}>{children}</Theme>;
}
export const useMode = () => use(Theme);
/** The letters of the phone are enlarged enough for what stands side by side to go one under the other. */
export const useBigText = () => useWindowDimensions().fontScale >= 1.3;
export const useColors = (): Record<Color, string> => PALETTES[use(Theme)];

export type Tone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'violet' | 'teal' | 'marine';
export const toneColors = (tone: Tone): { bg: Color; fg: Color } =>
  tone === 'neutral' ? { bg: 'surface-3', fg: 'text-2' } : tone === 'marine' ? { bg: 'bleu-pale', fg: 'marine-text' } : { bg: `${tone}-bg`, fg: `${tone}-fg` };
