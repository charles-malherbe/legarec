import { displayOf, LOW_VISION_PRESET, LOW_VISION_THEME, STANDARD_DISPLAY, type DisplaySettings, type ThemeChoice } from '@legarec/contracts';
import { nativeHost } from '@legarec/platform';
import { applyDisplay, deviceDisplay } from '@legarec/tokens';
import { useEffect, useRef, useState } from 'react';

export interface Affichage {
  theme: ThemeChoice;
  display: DisplaySettings;
}

/**
 * No « Mode malvoyant » in the desktop application (25/12/2026, request of the user): the preset chosen in a browser is not
 * shown there, and stays as it is in the profile. The text size, the contrast and the rest are still set one by one.
 */
export const affichageVisible = (display: DisplaySettings): DisplaySettings => (nativeHost() && display.lowVision ? STANDARD_DISPLAY : display);

/** The device asks for more contrast (« contraste élevé » of the system). */
const deviceWantsContrast = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-contrast: more)').matches;

/**
 * What the device asks for while the person has chosen nothing (DECISIONS.md, 04/12/2026): its dark mode, and the
 * enhanced contrast when it asks for more contrast.
 */
export function affichageParDefaut(display: DisplaySettings = STANDARD_DISPLAY): DisplaySettings {
  return deviceWantsContrast() && display.contrast === 'standard' ? { ...display, contrast: 'enhanced' } : display;
}

/** The display kept on the device; the former « Aa » of the sign-in pages becomes the preset of « Mode malvoyant ». */
export function affichageDeLAppareil(): Affichage {
  const kept = deviceDisplay();
  const former = kept.display && Object.keys(kept.display).length === 1 && kept.display.lowVision === true;
  if (!kept.theme && !kept.display) return { theme: 'system', display: affichageParDefaut() };
  if (former && !nativeHost()) return { theme: LOW_VISION_THEME, display: LOW_VISION_PRESET };
  return { theme: kept.theme ?? 'system', display: affichageVisible(displayOf(kept.display)) };
}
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
  const { theme, displayChosen } = profile;
  const display = affichageVisible(profile.display);
  useEffect(() => {
    if (displayChosen || kept.current) return;
    kept.current = true;
    const device = affichageDeLAppareil();
    // Once, at the first session on this device: later changes come from the page itself.
    // Only a display the person chose on this device: not what the device asks for by itself.
    if (deviceDisplay().display && !standard(device.display)) keep(device);
  }, [displayChosen, keep]);
  // Nothing chosen yet: what the device asks for, until the person chooses.
  useEffect(() => applyDisplay(theme, displayChosen ? display : affichageParDefaut(display)), [theme, display, displayChosen]);
}
