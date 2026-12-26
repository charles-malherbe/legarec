import { deviceDisplay } from '@legarec/tokens';
import { phoneE164 } from '@legarec/contracts';
import { native } from './bridge';

const FIELD = 'input:not([type=checkbox], [type=radio], [type=button], [type=file]), textarea, [contenteditable]:not([contenteditable=false])';
const OUTSIDE = /^(?:https:|tel:|mailto:)/u;
export const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/iu;
/** `/debiteurs/<identifier>`, never `/debiteurs/nouveau` nor `/debiteurs/import`. */
const CASE = /^\/debiteurs\/(?!nouveau$|import$)([0-9a-z-]+)$/iu;
export const caseOf = (path: string): string | undefined => CASE.exec(path)?.[1];

/** The menu asked by a right click: that of a field, of a selected text, number or address, of a case, or none. Never that of a browser. */
export function menuFor(target: Element, selection: string): ['text' | 'edit' | 'case' | 'phone' | 'email', string?] | null {
  if (target.closest(FIELD)) return ['edit'];
  const selected = selection.trim();
  const phone = selected.length <= 24 ? phoneE164(selected) : null;
  if (phone) return ['phone', phone];
  if (EMAIL.test(selected)) return ['email', selected];
  if (selected) return ['text'];
  const link = target.closest('a[href]') ?? target.closest('tr')?.querySelector('a[href^="/debiteurs/"]');
  const key = caseOf(link?.getAttribute('href') ?? '');
  return key ? ['case', key] : null;
}

/** « rgb(17, 24, 39) », as the engine writes the colour of an element; none when it is not a plain one. */
export function colourOf(text: string): [number, number, number] | null {
  const parts = /^rgb\((\d+), (\d+), (\d+)\)$/u.exec(text);
  return parts && [Number(parts[1]), Number(parts[2]), Number(parts[3])];
}

/** The window itself takes the colour of the theme: seen for an instant at its edges while it grows. */
export function paintTheWindow(): void {
  const paint = () => {
    const colour = colourOf(getComputedStyle(document.body).backgroundColor);
    if (colour) native.paint(colour);
  };
  paint();
  new MutationObserver(paint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
}

/**
 * « Clair », « Sombre » or « Système », as chosen once signed in: the menus and the windows of the system take it too. With
 * « Système », the application follows Windows or macOS at once, when it turns dark in the evening.
 */
export function followTheTheme(): void {
  const root = document.documentElement;
  const chosen = () => deviceDisplay().theme ?? 'system';
  const dark = window.matchMedia('(prefers-color-scheme: dark)');
  let told: string | undefined;
  const tell = () => {
    const choice = chosen();
    if (choice !== told) native.theme(choice);
    told = choice;
  };
  const follow = () => {
    if (chosen() === 'system') root.dataset.theme = dark.matches ? 'dark' : 'light';
  };
  tell();
  new MutationObserver(tell).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  dark.addEventListener('change', follow);
}

/**
 * What gives a web page away (24/12/2026, request of the user): the menu of a right click, a link or a picture that can be
 * dragged, a zoom at the wheel, a file dropped beside its place that replaces the screen, a link opened inside the window.
 * The keys of a browser are refused by the native side (windows.rs); the texts that cannot be selected, by natif.css.
 */
export function behaveAsAnApplication(): void {
  document.addEventListener('contextmenu', (event) => {
    // A screen has opened its own: that of a document, for one.
    if (event.defaultPrevented) return;
    event.preventDefault();
    const menu = menuFor(event.target as Element, getSelection()?.toString() ?? '');
    if (menu) native.contextMenu(...menu);
  });
  document.addEventListener('dragstart', (event) => {
    if ((event.target as Element).closest?.('a, img, svg') && !(event.target as Element).closest('[draggable=true]')) event.preventDefault();
  });
  for (const type of ['dragover', 'drop'] as const)
    window.addEventListener(type, (event) => {
      if (!event.defaultPrevented) event.preventDefault();
    });
  window.addEventListener('wheel', (event) => void (event.ctrlKey && event.preventDefault()), { passive: false });
  document.addEventListener(
    'click',
    (event) => {
      const link = (event.target as Element).closest?.<HTMLAnchorElement>('a[href]');
      if (!link || link.hasAttribute('download') || !OUTSIDE.test(link.href) || link.origin === window.location.origin) return;
      event.preventDefault();
      native.openExternal(link.href);
    },
    true,
  );
}
