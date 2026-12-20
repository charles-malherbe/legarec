import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router';
import css from './AnnonceDePage.module.css';

export interface AnnonceDePageProps {
  /** The part of the portal, as the menu names it (« Débiteurs »); left out of the title when it is the page itself. */
  section?: string;
  /** Where the page is shown: its first h1 names it. */
  within?: string;
}

/** « Bâtiplus SAS · Débiteurs · Legarec »: the title of the page, then the part of the portal, then the firm. */
export function titreDePage(heading: string, section?: string): string {
  const parts = [heading.trim(), section?.trim()].filter((part): part is string => !!part);
  return [...new Set(parts), 'Legarec'].join(' · ');
}

/**
 * The title of each page (WCAG 2.4.2) read from its h1, which may come with its data, and, after a navigation, the
 * focus on that h1 and the new title said by screen readers (DECISIONS.md, 28/11/2026). A change of tab in the address
 * (`?onglet=`) is not a navigation: the page stays where it is.
 */
export function AnnonceDePage({ section, within = 'main' }: AnnonceDePageProps) {
  const { pathname } = useLocation();
  const [said, say] = useState('');
  // The address of the page shown before: the first load, run twice by StrictMode, is no navigation.
  const before = useRef(pathname);
  useEffect(() => {
    const moved = before.current !== pathname;
    before.current = pathname;
    let focused: HTMLElement | null = null;
    const update = () => {
      const heading = document.querySelector<HTMLElement>(`${within} h1`);
      const text = heading?.textContent?.trim();
      if (!heading || !text) return;
      const title = titreDePage(text, section);
      if (document.title !== title) document.title = title;
      // A page may draw its h1 again once its data has come: the focus, gone with the first one, follows to the second.
      if (moved && !focused?.isConnected) {
        const first = !focused;
        focused = heading;
        if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
        // Unless the person has already gone somewhere on the new page.
        const active = document.activeElement;
        const free = !active || active === document.body;
        if (free || (first && !document.querySelector(within)?.contains(active))) heading.focus({ preventScroll: true });
        if (first) say(title);
      }
    };
    update();
    const watch = new MutationObserver(update);
    watch.observe(document.body, { subtree: true, childList: true, characterData: true });
    return () => watch.disconnect();
  }, [pathname, section, within]);
  return (
    <div role="status" aria-live="polite" aria-atomic="true" className={css.said}>
      {said}
    </div>
  );
}
