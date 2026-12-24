import { createContext } from 'react';

/** Where the page draws what it shows beside itself (the debtor chosen): at the edge of the window, never in the page. */
export const PaneSlot = createContext<HTMLElement | null>(null);
