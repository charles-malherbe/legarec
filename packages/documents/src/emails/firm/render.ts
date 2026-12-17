import type { ReactElement } from 'react';
import { render } from '@react-email/render';
import { MSO_HEAD } from './components/layout';

/**
 * Rend un e-mail en HTML et en texte brut.
 * Ajoute au <head> le style conditionnel d'Outlook pour Windows, que React ne sait pas écrire.
 */
export async function renderToEmail(element: ReactElement): Promise<{ html: string; text: string }> {
  const [rawHtml, text] = await Promise.all([render(element), render(element, { plainText: true })]);
  const html = rawHtml.replace('</head>', `${MSO_HEAD}</head>`);
  return { html, text };
}
