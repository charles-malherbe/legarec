import Handlebars from 'handlebars';
import { sirenText, siretText, vatText } from '@legarec/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The logo of the media kit, as it is, and the fonts of the charte (`templates/pdf/charte`): inside the page, which fetches
 * nothing. Poppins 400, 500 and 700, the files of the cabinet's models of documents (06/12/2026), for every PDF.
 */
export function charteAssets(templates: string) {
  const inline = (file: string, type: string) => `data:${type};base64,${readFileSync(join(templates, 'charte', file)).toString('base64')}`;
  return {
    logo: inline('legarec-logo-horizontal-couleur.png', 'image/png'),
    poppins400: inline('poppins-latin-400-normal.woff2', 'font/woff2'),
    poppins500: inline('poppins-latin-500-normal.woff2', 'font/woff2'),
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
  // The numbers of a company as printed (11/12/2026): « 512 384 920 », « 512 384 920 00027 », « FR 76 512 384 920 ».
  engine.registerHelper('sirenOf', (value: unknown) => sirenText(typeof value === 'string' ? value : ''));
  engine.registerHelper('siretOf', (value: unknown) => siretText(typeof value === 'string' ? value : ''));
  engine.registerHelper('vatOf', (value: unknown) => vatText(typeof value === 'string' ? value : ''));
  return engine;
}

/**
 * A template of `templates/pdf` at the charte, compiled once and strict: each page receives the logo and the fonts
 * (`brand`) with its data.
 */
export function charteTemplate<T extends object>(templates: string, file: string): (data: T) => string {
  const template = charteEngine(templates).compile(readFileSync(join(templates, file), 'utf8'), { strict: true });
  const brand = charteAssets(templates);
  return (data) => template({ ...data, brand });
}
