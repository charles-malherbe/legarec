import { displayOf, LOW_VISION_PRESET, STANDARD_DISPLAY, type DisplaySettings, type ThemeChoice } from '@legarec/contracts';
import { applyDisplay, deviceDisplay } from '@legarec/tokens';
import { useEffect, useRef, useState } from 'react';

export interface Affichage {
  theme: ThemeChoice;
  display: DisplaySettings;
}

/** The display kept on the device; the former « Aa » of the sign-in pages becomes the preset of « Mode malvoyant ». */
export function affichageDeLAppareil(): Affichage {
  const kept = deviceDisplay();
  const former = kept.display && Object.keys(kept.display).length === 1 && kept.display.lowVision === true;
  return { theme: kept.theme ?? 'light', display: former ? LOW_VISION_PRESET : displayOf(kept.display) };
}

/** « Aa »: one click applies the preset of « Mode malvoyant », the next one comes back to the standard display. */
export const basculerMalvoyant = (display: DisplaySettings): DisplaySettings => (display.lowVision ? STANDARD_DISPLAY : LOW_VISION_PRESET);
const standard = (display: DisplaySettings) =>
  (Object.keys(STANDARD_DISPLAY) as (keyof DisplaySettings)[]).every((key) => display[key] === STANDARD_DISPLAY[key]);

/** Pages without an account (sign-in, payment portal): the display stays on the device. */
export function useAffichageAppareil(): [Affichage, (next: Affichage) => void] {
  const [chosen, choose] = useState(affichageDeLAppareil);
  useEffect(() => applyDisplay(chosen.theme, chosen.display), [chosen]);
  return [chosen, choose];
}

/**
 * Signed-in pages: the display of the profile, on every device (DECISIONS.md, 28/11/2026). While the profile has none
 * yet, a display chosen on the sign-in page of this device is kept in it, once: `keep` saves it.
 */
export function useAffichageProfil(profile: Affichage & { displayChosen: boolean }, keep: (device: Affichage) => void): void {
  const kept = useRef(false);
  const { theme, display, displayChosen } = profile;
  useEffect(() => {
    if (displayChosen || kept.current) return;
    kept.current = true;
    const device = affichageDeLAppareil();
    // Once, at the first session on this device: later changes come from the page itself.
    if (!standard(device.display)) keep(device);
  }, [displayChosen, keep]);
  useEffect(() => applyDisplay(theme, display), [theme, display]);
}
