export type ThemeChoice = 'light' | 'dark' | 'system';

/**
 * What the page shows of the display settings (packages/contracts/src/display.ts, which validates them): the same
 * keys, read here without depending on the contracts. Each one becomes an attribute of <html>, the only place read by
 * tokens.css and styles.css.
 */
export interface DisplayAttributes {
  lowVision: boolean;
  textSize: number;
  contrast: string;
  spacing: string;
  font: string;
  underlineLinks: boolean;
  strongFocus: boolean;
  iconLabels: boolean;
  messages: string;
  motion: string;
}
/** The copy kept on the device, read before the page draws by display-early.js: the display only, never a token. */
export const DEVICE_DISPLAY = 'lg-display';

/** `textSize` becomes data-text-size, and so on; `lowVision`, the former « Mode malvoyant », is shown by nothing. */
const ATTRIBUTES = ['textSize', 'contrast', 'spacing', 'font', 'underlineLinks', 'strongFocus', 'iconLabels', 'messages', 'motion'] as const;

/** The theme last applied: « Système » keeps following the device while the page is open. */
let followed: ThemeChoice = 'system';
let listening = false;
/**
 * The device changes its theme while the page is open (sunset, a setting): a page on « Système » follows at once, without
 * a reload (28/12/2026, « Automatique partout »). One listener for the page, whatever the number of calls.
 */
function followDevice(choice: ThemeChoice): void {
  followed = choice;
  if (listening) return;
  const device = window.matchMedia?.('(prefers-color-scheme: dark)');
  if (!device?.addEventListener) return;
  listening = true;
  device.addEventListener('change', (now) => {
    if (followed === 'system') document.documentElement.dataset.theme = now.matches ? 'dark' : 'light';
  });
}

/** Applies the theme and the display settings on <html>, and keeps a copy on the device for the next load. */
export function applyDisplay(choice: ThemeChoice, display: DisplayAttributes): void {
  const root = document.documentElement;
  const dark = choice === 'dark' || (choice === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  followDevice(choice);
  // Each setting has its own styles (styles.css): the single data-a11y of the mockup is no longer set.
  delete root.dataset.a11y;
  for (const key of ATTRIBUTES) root.dataset[key] = String(display[key]);
  try {
    localStorage.setItem(DEVICE_DISPLAY, JSON.stringify({ theme: choice, display }));
  } catch {
    // A private window without storage: the page still shows the display, only the next load forgets it.
  }
}

/** The display kept on the device, as written by applyDisplay, or by the former keys of the sign-in pages. */
export function deviceDisplay(): { theme?: ThemeChoice; display?: Partial<DisplayAttributes> } {
  try {
    const kept = localStorage.getItem(DEVICE_DISPLAY);
    if (kept) return JSON.parse(kept) as { theme?: ThemeChoice; display?: Partial<DisplayAttributes> };
    const dark = localStorage.getItem('lg-login-dark') === 'true';
    return { theme: dark ? 'dark' : undefined };
  } catch {
    return {};
  }
}
