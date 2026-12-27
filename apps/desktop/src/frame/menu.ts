import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const NARROW = '(max-width: 1023px)';
const watch = (notify: () => void) => {
  const query = window.matchMedia?.(NARROW);
  query?.addEventListener('change', notify);
  return () => query?.removeEventListener('change', notify);
};

/** The menu beside the page: whole or its icons, as chosen; in a narrow window its icons, and whole over the page when asked. */
export function useMenu(chosen: boolean, onChosen?: (folded: boolean) => void) {
  const narrow = useSyncExternalStore(watch, () => window.matchMedia?.(NARROW).matches ?? false);
  const [folded, setFolded] = useState(chosen);
  const [asked, setAsked] = useState(false);
  const over = narrow && asked;
  const toggle = useCallback(() => {
    if (narrow) return setAsked((before) => !before);
    setFolded(!folded);
    onChosen?.(!folded);
  }, [narrow, folded, onChosen]);
  // Ctrl + B, as in the other software with a side bar.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const field = event.target instanceof HTMLElement && event.target.isContentEditable;
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'b' || field) return;
      event.preventDefault();
      toggle();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [toggle]);
  return { folded: narrow ? !over : folded, over, toggle, leave: useCallback(() => setAsked(false), []) };
}
