import { cloneElement, useCallback, useEffect, useRef, useState, type ReactElement, type Ref } from 'react';

/**
 * The value, once it has stopped changing for `wait` milliseconds (a search typed letter by letter, a text checked as one
 * writes). Same shape as the hook of Mantine it replaces (19/12/2026): the first value at once, then the settled ones.
 */
export function useDebouncedValue<T>(value: T, wait: number): readonly [T] {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return [settled] as const;
}

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex], [contenteditable]:not([contenteditable="false"]), audio[controls], video[controls]';
const shown = (element: HTMLElement) => {
  if (element.closest('[hidden], [inert]')) return false;
  for (let node: HTMLElement | null = element; node; node = node.parentElement) {
    const style = getComputedStyle(node);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
};
const focusable = (element: HTMLElement) => !(element as HTMLButtonElement).disabled && shown(element);
const tabbable = (element: HTMLElement) => focusable(element) && element.tabIndex >= 0;
/** The elements Tab reaches inside `node`, in the order of the page. */
export const tabbablesOf = (node: HTMLElement) => [...node.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(tabbable);

/**
 * Keeps the keyboard inside a window while `active` (19/12/2026, in place of the hook of Mantine, same behaviour): the
 * element marked `data-autofocus` takes the focus, else the first one Tab reaches, else the window itself; Tab and
 * Maj+Tab then go round inside it.
 */
export function useFocusTrap(active = true): (node: HTMLElement | null) => void {
  const cleanup = useRef<(() => void) | null>(null);
  return useCallback(
    (node: HTMLElement | null) => {
      cleanup.current?.();
      cleanup.current = null;
      if (!active || !node) return;
      const timer = setTimeout(() => {
        if (!node.isConnected || node.contains(document.activeElement)) return;
        const candidates = [...node.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first =
          node.querySelector<HTMLElement>('[data-autofocus]') ??
          candidates.find(tabbable) ??
          candidates.find(focusable) ??
          (node.hasAttribute('tabindex') ? node : null);
        first?.focus();
      });
      const onKeyDown = (event: KeyboardEvent) => {
        if (event.key !== 'Tab') return;
        const items = tabbablesOf(node);
        if (items.length === 0) {
          event.preventDefault();
          return;
        }
        const head = items[0]!;
        const tail = items[items.length - 1]!;
        const at = document.activeElement;
        if (event.shiftKey && (at === head || at === node)) {
          event.preventDefault();
          tail.focus();
        } else if (!event.shiftKey && at === tail) {
          event.preventDefault();
          head.focus();
        }
      };
      node.addEventListener('keydown', onKeyDown);
      cleanup.current = () => {
        clearTimeout(timer);
        node.removeEventListener('keydown', onKeyDown);
      };
    },
    [active],
  );
}

/** `useFocusTrap` on the one element it wraps (in place of `FocusTrap` of Mantine), which has no ref of its own. */
export function PiegeFocus({ active = true, children }: { active?: boolean; children: ReactElement<{ ref?: Ref<HTMLElement> }> }) {
  const ref = useFocusTrap(active);
  return cloneElement(children, { ref });
}
