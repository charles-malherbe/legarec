import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The logo of the media kit, as it is, and the fonts of the charte (`templates/pdf/charte`): inside the page, which fetches
 * nothing. Poppins 400, 500 and 700, the files of the cabinet's models of documents (06/12/2026),
 * and Roboto Bold for the titles (29/12/2026), for every PDF.
 */
export function charteAssets(templates: string) {
  const inline = (file: string, type: string) => `data:${type};base64,${readFileSync(join(templates, 'charte', file)).toString('base64')}`;
  return {
    logo: inline('legarec-logo-horizontal-couleur.png', 'image/png'),
    poppins400: inline('poppins-latin-400-normal.woff2', 'font/woff2'),
    poppins500: inline('poppins-latin-500-normal.woff2', 'font/woff2'),
    poppins700: inline('poppins-latin-700-normal.woff', 'font/woff'),
    roboto700: inline('roboto-latin-700-normal.woff', 'font/woff'),
  };
}
export type CharteAssets = ReturnType<typeof charteAssets>;
