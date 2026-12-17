import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/**
 * A page of the firm as HTML, for the PDF engine (`PdfRenderer`, Chromium without JavaScript nor network): static markup,
 * nothing to hydrate, every value escaped by React.
 */
export const renderPage = (page: ReactElement): string => `<!doctype html>${renderToStaticMarkup(page)}`;
