import { useEffect, useLayoutEffect, useState, type RefCallback } from 'react';

/** Under it, a row is a card on a phone: as tall as what it holds, rather than blank on a small screen. */
const WIDE = '(min-width: 768px)';

/** The rows of the list; not what opens under one of them, nor the room of the rows a long table does not draw. */
const rowsOf = (list: HTMLElement) =>
  [...list.children].filter((row): row is HTMLElement => row instanceof HTMLElement && !row.hasAttribute('data-hors-ligne') && row.ariaHidden !== 'true');

function equalise(list: HTMLElement, keep: boolean): void {
  const rows = rowsOf(list);
  const before = list.style.getPropertyValue('--ligne');
  // Each row at its own height first, or the list would never get shorter; a long table, whose rows come and go, only grows.
  if (!keep) list.style.removeProperty('--ligne');
  const heights = rows.length > 1 && window.matchMedia?.(WIDE).matches ? rows.map((row) => row.getBoundingClientRect().height) : [];
  const tallest = Math.max(0, ...heights);
  const next = tallest - Math.min(tallest, ...heights) > 0.5 ? `${Math.ceil(tallest)}px` : keep ? before : '';
  if (next) list.style.setProperty('--ligne', next);
  else list.style.removeProperty('--ligne');
}

/**
 * Every row of a list is as tall as its tallest one (26/12/2026, request of the user). CSS alone cannot say it of a table,
 * nor of a list that scrolls. The rows read `--ligne`: `height` in a table, `min-height` elsewhere.
 */
export function useLignesEgales<Element extends HTMLElement>(keep = false): RefCallback<Element> {
  const [list, setList] = useState<Element | null>(null);
  // At each drawing: another filter, another page, a text that changed.
  useLayoutEffect(() => {
    if (list) equalise(list, keep);
  });
  useEffect(() => {
    if (!list || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => equalise(list, keep));
    observer.observe(list);
    return () => observer.disconnect();
  }, [list, keep]);
  return setList;
}
