import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { charteAssets, charteEngine } from '../platform/pdf/charte';

const block = (templates: string, name: string) => readFileSync(join(templates, 'letter', `${name}.hbs`), 'utf8');

/** The blocks of a letter an e-mail of the catalogue quotes too (`en_tete`, `mentions_recouvrement`), without the signature. */
export function letterBlocks(templates: string, engine: typeof Handlebars = Handlebars.create()): typeof Handlebars {
  engine.registerPartial('en_tete', block(templates, 'en_tete'));
  engine.registerPartial('mentions_recouvrement', block(templates, 'mentions_recouvrement'));
  return engine;
}

/** What the page of a letter reads besides the blocks: its body, its subject and the reference of its case. */
export interface LetterPage {
  content: string;
  lettre: { objet: string };
  dossier: { reference: string };
}

/**
 * The page of a letter (`letter.hbs`) and its blocks, laid out as the cabinet's models of documents (06/12/2026): the
 * charte, the logo of the kit, and in a letter the block of the mentions opened by the signature (`signature.hbs`).
 * `engine` fills the template of Paramètres › Modèles; `page` puts its body in the page.
 */
export function letterLayout(templates: string) {
  const engine = letterBlocks(templates, charteEngine(templates));
  engine.registerPartial('mentions_recouvrement', `${block(templates, 'signature')}${block(templates, 'mentions_recouvrement')}`);
  const layout = engine.compile(readFileSync(join(templates, 'letter.hbs'), 'utf8'), { strict: true });
  const brand = charteAssets(templates);
  return {
    engine,
    // The reference is written in the style of the page (« Réf. … (suite) »): letters, digits and dashes only.
    page: ({ content, lettre, dossier }: LetterPage) => layout({ content, lettre, dossier: { reference: dossier.reference.replace(/[^\w-]/gu, '') }, brand }),
  };
}
