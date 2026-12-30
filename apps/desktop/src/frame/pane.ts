import { createContext } from 'react';

/** The width of the window in rem, as the width conditions of the styles count it: a larger text needs more room. */
export const windowRem = () => window.innerWidth / parseFloat(getComputedStyle(document.documentElement).fontSize || '16');
/** Under it, `DebtorPane.module.css` draws no pane. */
export const hasCasePane = () => windowRem() >= 64;

/** Where the page draws what it shows beside itself (the debtor chosen): at the edge of the window, never in the page. */
export const PaneSlot = createContext<HTMLElement | null>(null);
