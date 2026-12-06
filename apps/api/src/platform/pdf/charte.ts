import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The logo of the media kit, as it is, and the fonts of the charte (`templates/pdf/charte`): inside the page, which fetches
 * nothing. Poppins 700 is the file of the cabinet's models of documents (06/12/2026); Lora and Poppins 600 stay for the
 * report until it takes the charte of the models.
 */
export function charteAssets(templates: string) {
  const inline = (file: string, type: string) => `data:${type};base64,${readFileSync(join(templates, 'charte', file)).toString('base64')}`;
  return {
    logo: inline('legarec-logo-horizontal-couleur.png', 'image/png'),
    lora: inline('lora-latin-700-normal.woff2', 'font/woff2'),
    poppins400: inline('poppins-latin-400-normal.woff2', 'font/woff2'),
    poppins500: inline('poppins-latin-500-normal.woff2', 'font/woff2'),
    poppins600: inline('poppins-latin-600-normal.woff2', 'font/woff2'),
    poppins700: inline('poppins-latin-700-normal.woff', 'font/woff'),
  };
}
export type CharteAssets = ReturnType<typeof charteAssets>;

/**
 * A Handlebars of its own with the partial `charte` (`{{> charte}}` in the head of a page: fonts, colours, tables, boxes),
 * which reads `brand` from the data of the page.
 */
export function charteEngine(templates: string): typeof Handlebars {
  const engine = Handlebars.create();
  engine.registerPartial('charte', readFileSync(join(templates, 'charte', 'charte.hbs'), 'utf8'));
  return engine;
}
