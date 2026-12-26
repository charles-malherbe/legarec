/**
 * Every line of a list as high as its highest (user's request, 26/12/2026): a name on two lines no longer makes a list look
 * uneven, and no text is cut for it. Given as the `ref` of the `ul`, the `ol`, the `tbody`, or the `table`
 * when its rows are in several groups.
 *
 * What opens under a line, or fills the room of the rows not drawn, carries `data-free`: it neither gives nor takes the
 * height. A long table (`data-virtual`) only knows the rows drawn: its height grows while it scrolls, and never shrinks
 * under the reader, except when the width changes.
 */
export function lignesEgales(list: HTMLElement | null) {
  if (!list) return undefined;
  let height = 0;
  let width = 0;
  const level = () => {
    const children = list instanceof HTMLTableElement ? [...list.tBodies].flatMap((group) => [...group.rows]) : [...list.children];
    const rows = children.filter((row): row is HTMLElement => row instanceof HTMLElement && !row.hasAttribute('data-free'));
    // A row of a table takes `height` for its minimum; anything else needs `min-height`, or a longer text would overflow.
    const property = rows[0] && getComputedStyle(rows[0]).display === 'table-row' ? 'height' : 'minHeight';
    const give = (value: string) => rows.forEach((row) => Object.assign(row.style, { height: '', minHeight: '', [property]: value }));
    give('');
    width = list.clientWidth;
    height = Math.max(list.hasAttribute('data-virtual') ? height : 0, ...rows.map((row) => row.getBoundingClientRect().height));
    if (rows.length > 1 && height > 0) give(`${height}px`);
  };
  level();
  // The rows and their texts change: before the next drawing, so nothing jumps.
  const content = new MutationObserver(level);
  content.observe(list, { childList: true, subtree: true, characterData: true });
  // The width or the size of the text changes. In a frame of its own: it changes the very box observed.
  let frame = 0;
  const box = new ResizeObserver(() => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => {
      if (list.clientWidth !== width) height = 0;
      level();
    });
  });
  box.observe(list);
  // A font that comes late changes the rows, but not the box of a list that scrolls. jsdom has no `document.fonts`.
  const fonts = document.fonts as FontFaceSet | undefined;
  fonts?.addEventListener('loadingdone', level);
  return () => {
    fonts?.removeEventListener('loadingdone', level);
    cancelAnimationFrame(frame);
    content.disconnect();
    box.disconnect();
  };
}
