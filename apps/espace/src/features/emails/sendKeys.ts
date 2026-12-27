import type { KeyboardEvent } from 'react';

/** Ctrl + Entrée (⌘ + Entrée on a Mac) sends, as in a mail program: before the editor makes a new line of it. */
export const sendWithKeys = (ready: boolean, send: () => void) => (event: KeyboardEvent) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;
  event.preventDefault();
  event.stopPropagation();
  if (ready && !event.repeat) send();
};
