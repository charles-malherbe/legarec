import { native } from './bridge';

const FIELD = 'input:not([type=checkbox], [type=radio], [type=button], [type=file]), textarea, [contenteditable]:not([contenteditable=false])';
const OUTSIDE = /^(?:https:|tel:|mailto:)/u;
/** `/debiteurs/<identifier>`, never `/debiteurs/nouveau` nor `/debiteurs/import`. */
const CASE = /^\/debiteurs\/(?!nouveau$|import$)([0-9a-z-]+)$/iu;
export const caseOf = (path: string): string | undefined => CASE.exec(path)?.[1];

/** The menu asked by a right click: that of a field, of a selected text, of a case, or none. Never that of a browser. */
export function menuFor(target: Element, selection: string): ['text' | 'edit' | 'case', string?] | null {
  if (target.closest(FIELD)) return ['edit'];
  if (selection.trim()) return ['text'];
  const link = target.closest('a[href]') ?? target.closest('tr')?.querySelector('a[href^="/debiteurs/"]');
  const key = caseOf(link?.getAttribute('href') ?? '');
  return key ? ['case', key] : null;
}

/**
 * What gives a web page away (24/12/2026, request of the user): the menu of a right click, a link or a picture that can be
 * dragged, a zoom at the wheel, a file dropped beside its place that replaces the screen, a link opened inside the window.
 * The keys of a browser are refused by the native side (windows.rs); the texts that cannot be selected, by natif.css.
 */
export function behaveAsAnApplication(): void {
  document.addEventListener('contextmenu', (event) => {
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
