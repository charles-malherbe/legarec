import { createContext } from 'react';

/**
 * True in the desktop application (25/12/2026), whose window is lower than the page of a browser: the toolbars hold on one
 * line, the notices fold, a list of one page shows no pagination. The portal keeps its layout.
 */
export const AffichageCompact = createContext(false);
