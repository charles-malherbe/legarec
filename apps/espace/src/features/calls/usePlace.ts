import { useSyncExternalStore } from 'react';

const TABS = '(min-width: 768px) and (max-width: 1279px)';
const ASIDE = '(min-width: 1280px) and (max-width: 1599px), (min-width: 1280px) and (max-height: 859px)';
const watch = (notify: () => void) => {
  const queries = [TABS, ASIDE].map((query) => window.matchMedia?.(query));
  for (const query of queries) query?.addEventListener('change', notify);
  return () => {
    for (const query of queries) query?.removeEventListener('change', notify);
  };
};

/**
 * The room of the page « Appels » (27/12/2026), so that nothing has to be scrolled to during a call:
 * `all` shows its parts together (a large screen; on a phone, one under the other), `aside` keeps the sheet and puts the
 * queue, the script and the coordinates under tabs beside it, `tabs` puts the sheet under them too.
 */
export type Place = 'all' | 'aside' | 'tabs';
export const usePlace = () =>
  useSyncExternalStore<Place>(watch, () => (window.matchMedia?.(TABS).matches ? 'tabs' : window.matchMedia?.(ASIDE).matches ? 'aside' : 'all'));
