import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';
import css from './LigneChiffres.module.css';

export interface LigneChiffresProps {
  /** Names the row, and what the keyboard scrolls when it is wider than its place. */
  label: string;
  /** One element that holds the figures, each of them its direct child: a `div` of `Indicateur`, or a `dl`. */
  children: ReactNode;
  className?: string;
}

/**
 * The key figures of a page, always on one row (request of 22/12/2026): never a second line of them, whatever the width
 * or the size of the text. Columns share the width; once each has reached its smallest size, the row scrolls inside its
 * frame, with the next figure showing at its edge, and the page itself never does.
 */
export function LigneChiffres({ label, children, className }: LigneChiffresProps) {
  const row = useRef<HTMLElement>(null);
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const element = row.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => setScrolls(element.scrollWidth > element.clientWidth + 1));
    observer.observe(element);
    // The figures arrive after their skeletons, and change with the period.
    if (element.firstElementChild) observer.observe(element.firstElementChild);
    return () => observer.disconnect();
  }, []);
  // Figures that replace their skeletons may overflow without changing the size of any box: measured at each drawing too.
  useEffect(() => {
    const element = row.current;
    if (element) setScrolls(element.scrollWidth > element.clientWidth + 1);
  }, [children]);
  return (
    // In the order of the keyboard only while there is something to scroll.
    <section ref={row} aria-label={label} className={cn(css.root, className)} tabIndex={scrolls ? 0 : undefined}>
      {children}
    </section>
  );
}
