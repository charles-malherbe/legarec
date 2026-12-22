import type { MouseEvent, PointerEvent } from 'react';
import './ligneCliquable.module.css';

/** What keeps its own click inside a row. */
const OWN_CLICK = 'a, button, input, select, textarea, label, summary, [role="button"], [role="checkbox"], [role="menuitem"], [contenteditable="true"]';
const OPENER = ':is(a[href], button)[data-opens], [data-opens] :is(a[href], button)';

/** The press that closes a bubble or a menu left open only closes it. */
let closesBubble = false;

function openerOf(event: MouseEvent<HTMLElement>): HTMLElement | null {
  const row = event.currentTarget;
  const target = event.target as Element;
  // A bubble or a window opened from the row is drawn elsewhere in the page, but its clicks reach the row through React.
  if (closesBubble || !row.contains(target) || target.closest(OWN_CLICK)) return null;
  const selection = window.getSelection();
  if (selection && selection.toString() && selection.anchorNode && row.contains(selection.anchorNode)) return null;
  return row.querySelector<HTMLElement>(OPENER);
}
const inNewTab = (opener: HTMLElement | null) => {
  if (opener instanceof HTMLAnchorElement) window.open(opener.href, '_blank', 'noopener');
};

/**
 * A click anywhere on the row does what its main link does (22/12/2026): spread on the row, with `data-opens` on that link,
 * or on what holds it. For the mouse and the finger only: the link stays the one stop of the keyboard and of screen
 * readers. Ctrl, Cmd or the middle button open a new tab, as on the link; selecting text opens nothing.
 */
export const ligneCliquable = {
  'data-row-opens': '',
  onPointerDown: (event: PointerEvent<HTMLElement>) => {
    closesBubble = !!document.querySelector('[aria-haspopup][aria-expanded="true"]') && event.currentTarget.contains(event.target as Node);
  },
  onClick: (event: MouseEvent<HTMLElement>) => {
    const opener = openerOf(event);
    closesBubble = false;
    if (event.ctrlKey || event.metaKey) inNewTab(opener);
    else opener?.click();
  },
  onAuxClick: (event: MouseEvent<HTMLElement>) => {
    if (event.button === 1) inNewTab(openerOf(event));
  },
};
