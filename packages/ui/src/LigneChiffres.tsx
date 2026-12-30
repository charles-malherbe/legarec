import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';
import css from './LigneChiffres.module.css';

export interface LigneChiffresProps {
  /** Names the row, and what the keyboard scrolls when it is wider than its place. */
  label: string;
  /** One element that holds the figures, each of them its direct child: a `div` of `Indicateur`, or a `dl`. */
  children: ReactNode;
  /** One card per figure, on the page itself (26/12/2026); without it, the figures share the frame around them. */
  cards?: boolean;
  className?: string;
}

/**
 * The key figures of a page, always on one row (request of 22/12/2026): never a second line of them, whatever the width
 * or the size of the text. Columns share the width; once each has reached its smallest size, the row scrolls inside its
 * frame, and the page itself never does. On a phone, three figures share the row; from four, it shows two at a time, whole,
 * and slides to the next ones, which dots under it announce (24/12/2026): no figure cut at the edge.
 */
export function LigneChiffres({ label, children, cards, className }: LigneChiffresProps) {
  const row = useRef<HTMLElement>(null);
  const [scrolls, setScrolls] = useState(false);
  // How many widths of the row the figures take, and which one is shown: the dots under it, on a phone (24/12/2026).
  const [{ views, view }, setViews] = useState({ views: 1, view: 0 });
  useEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const measure = () => {
      const hidden = element.scrollWidth - element.clientWidth;
      const count = hidden > 1 ? Math.max(2, Math.ceil(element.scrollWidth / element.clientWidth - 0.1)) : 1;
      const shown = hidden > 1 ? Math.round((element.scrollLeft / hidden) * (count - 1)) : 0;
      setScrolls(hidden > 1);
      setViews((before) => (before.views === count && before.view === shown ? before : { views: count, view: shown }));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    // The figures arrive after their skeletons, and change with the period.
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    element.addEventListener('scroll', measure, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', measure);
    };
  }, []);
  // Figures that replace their skeletons may overflow without changing the size of any box: measured at each drawing too.
  useEffect(() => {
    const element = row.current;
    if (element) setScrolls(element.scrollWidth > element.clientWidth + 1);
  }, [children]);
  return (
    <div className={css.box}>
      {/* In the order of the keyboard only while there is something to scroll. */}
      <section ref={row} aria-label={label} className={cn(css.root, className)} data-cards={cards || undefined} tabIndex={scrolls ? 0 : undefined}>
        {children}
      </section>
      {views > 1 && (
        <div aria-hidden className={css.dots}>
          {Array.from({ length: views }, (_, index) => (
            <span key={index} data-on={index === view || undefined} />
          ))}
        </div>
      )}
    </div>
  );
}
