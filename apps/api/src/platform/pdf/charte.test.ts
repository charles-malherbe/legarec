import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { letterBlocks, letterLayout } from '../../letters/layout';
import { charteAssets } from './charte';

const templates = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));
/** Every template of a PDF, with the blocks and the partial of the charte, without their comments (`{{!-- … --}}`). */
const sources = ['', 'letter', 'billing', 'charte'].flatMap((folder) =>
  readdirSync(join(templates, folder))
    .filter((file) => file.endsWith('.hbs'))
    .map((file) => ({ file: join(folder, file), text: readFileSync(join(templates, folder, file), 'utf8').replace(/\{\{!--[\s\S]*?--\}\}/gu, '') })),
);
/** The fixed documents, React pages of `packages/documents` since the end of Handlebars (15/12/2026); the charte has its own test. */
const documents = fileURLToPath(new URL('../../../../../packages/documents/src/pdf/', import.meta.url));
const pageSources = readdirSync(documents)
  .filter((file) => file.endsWith('.tsx') && file !== 'Charte.tsx')
  .map((file) => ({ file, text: readFileSync(join(documents, file), 'utf8') }));
/** Every page of a PDF still written in Handlebars: the letter, laid out as the cabinet's models of documents (06/12/2026). */
const PAGES = readdirSync(templates).filter((file) => file.endsWith('.hbs'));

describe('the charte of the documents (models of the cabinet, 06/12/2026)', () => {
  it('embeds the logo of the media kit as it is, and Poppins 400, 500 and 700, its only fonts', () => {
    const brand = charteAssets(templates);
    expect(Object.keys(brand)).toEqual(['logo', 'poppins400', 'poppins500', 'poppins700']);
    expect(readdirSync(join(templates, 'charte')).filter((file) => /\.woff2?$/u.test(file))).toEqual([
      'poppins-latin-400-normal.woff2',
      'poppins-latin-500-normal.woff2',
      'poppins-latin-700-normal.woff',
    ]);
    const logo = readFileSync(fileURLToPath(new URL('../../../../../infra/media/marque/legarec-logo-horizontal-couleur.png', import.meta.url)));
    expect(brand.logo).toBe(`data:image/png;base64,${logo.toString('base64')}`);
    for (const font of [brand.poppins400, brand.poppins500]) expect(font).toMatch(/^data:font\/woff2;base64,d09GMg/u);
    // The bold of the models, a WOFF (« wOFF »), under the licence of Poppins already joined.
    expect(brand.poppins700).toMatch(/^data:font\/woff;base64,d09GRg/u);
    expect(readFileSync(join(templates, 'charte', 'LICENSE-Poppins.txt'), 'utf8')).toContain('Poppins-Bold.ttf');
  });

  it('runs nothing and fetches nothing, never offers a card and never writes a value of the firm', () => {
    for (const { file, text } of [...sources, ...pageSources]) {
      expect(text, file).not.toMatch(/<script|https?:\/\/|url\((?!'\{\{\{brand\.)/iu);
      expect(text, file).not.toMatch(/carte bancaire|par carte|\bCB\b/iu);
      // The address, the RCS, the bank and the contacts of the firm come from Paramètres › Cabinet.
      expect(text, file).not.toMatch(/Monge|FR76|RCS Paris|@legarec\.fr|01 87 88 02 98|CCBP/iu);
    }
  });

  it('never colours a text with the gold, kept for the rules', () => {
    for (const { file, text } of [...sources, ...pageSources]) expect(text, file).not.toMatch(/(?<![-\w])color:\s*(?:#FCBE03|var\(--gold\))/iu);
  });

  it('is the head of every page of a PDF, which carries the logo of the kit', () => {
    expect(PAGES).toEqual(['letter.hbs']);
    for (const file of PAGES) {
      const text = readFileSync(join(templates, file), 'utf8');
      expect(text, file).toContain('{{> charte}}');
      expect(text, file).toMatch(/<img class="logo[^"]*" src="\{\{\{brand\.logo\}\}\}"/u);
      expect(text, file).not.toMatch(/font-family:\s*(?:Arial|'Lora')/u);
    }
    // The fixed documents (15/12/2026): each page holds the charte, and the logo of the kit, alone or beside the firm.
    const parts = pageSources.find((item) => item.file === 'parts.tsx')!.text;
    expect(parts).toContain('<Charte assets={assets} />');
    expect(parts).toMatch(/<img className="logo" src=\{assets\.logo\}/u);
    const pages = pageSources.filter((item) => item.file !== 'parts.tsx');
    expect(pages.map((item) => item.file)).toEqual(['CaseStatement.tsx', 'PaymentPlan.tsx', 'Receipt.tsx', 'Report.tsx', 'Rib.tsx', 'Statement.tsx']);
    for (const { file, text } of pages) {
      expect(text, file).toContain('<PdfPage ');
      expect(text, file).toMatch(/<IssuerHead |<img className="logo" src=\{assets\.logo\}/u);
      expect(text, file).not.toMatch(/font-family:\s*(?:Arial|'Lora')/u);
    }
    // An invoice, a quote or a contract (13/12/2026): its page holds the charte, its fixed header the logo of the kit.
    expect(readFileSync(join(templates, 'billing', 'page.hbs'), 'utf8')).toContain('{{> charte}}');
    expect(readFileSync(join(templates, 'billing', 'en_tete.hbs'), 'utf8')).toMatch(/<img class="logo" src="\{\{\{brand\.logo\}\}\}"/u);
  });

  it('keeps the blocks a letter shares with the e-mails free of the logo, the fonts and the styles', () => {
    for (const name of ['en_tete', 'mentions_recouvrement', 'signature']) {
      const text = readFileSync(join(templates, 'letter', `${name}.hbs`), 'utf8');
      // The signature of a letter draws one image only: that of the Directeur signataire (question 308), given by the API.
      expect(text, name).not.toMatch(name === 'signature' ? /data:|<style|brand\./u : /data:|<img|<style|brand\./u);
    }
    // An e-mail quotes the mentions without the signature of a letter; a letter opens them with it.
    const data = {
      cabinet: {
        nom: 'LEGAREC',
        adresse: '18 rue de la Paix, 75002 Paris',
        siren: '123 456 789',
        titulaire: 'LEGAREC',
        ordre_cheques: 'LEGAREC',
        adresse_cheques: '18 rue de la Paix, 75002 Paris',
      },
      creancier: { nom: 'Matériaux Delta', adresse: '', siren: '' },
      dossier: { reference: 'LGR-2026-04812' },
      creance: { factures: [], principal: '48 200.00 €', interets: '0.00 €', indemnites: '40.00 €' },
      paiement: { iban: 'FR76 3000 6000 0112 3456 7890 189', lien: 'paiement.legarec.fr' },
    };
    const email = letterBlocks(templates).compile('{{> mentions_recouvrement}}', { strict: true })(data);
    const letter = letterLayout(templates).engine.compile('{{> mentions_recouvrement}}', { strict: true })(data);
    expect(email).not.toContain('Service recouvrement');
    expect(letter).toContain('Service recouvrement');
    expect(letter.indexOf('Service recouvrement')).toBeLessThan(letter.indexOf('Détail de la créance'));
    // Without an image, as before; with that of the Directeur signataire (question 308), under « Pour le cabinet … ».
    expect(letter).not.toContain('<img');
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const signed = letterLayout(templates).engine.compile('{{> mentions_recouvrement}}', { strict: true })({ ...data, signature: { image } });
    expect(signed).toContain(`<img class="signed" src="${image}" alt="Signature">`);
    expect(signed.indexOf('Pour le cabinet LEGAREC')).toBeLessThan(signed.indexOf('<img class="signed"'));
    expect(signed.indexOf('<img class="signed"')).toBeLessThan(signed.indexOf('Service recouvrement'));
    // Anything else than an image given by the API is never drawn.
    for (const forged of ['https://exemple.test/s.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,x" onerror="1'])
      expect(letterLayout(templates).engine.compile('{{> mentions_recouvrement}}', { strict: true })({ ...data, signature: { image: forged } })).not.toContain(
        '<img',
      );
  });

  it('numbers the pages from the second on, with the reference of the case, and lays the logo on the first', () => {
    const html = letterLayout(templates).page({
      content: '<p>Madame, Monsieur,</p>',
      lettre: { objet: 'Mise en demeure' },
      dossier: { reference: 'LGR-2026-04812"} *{' },
    });
    expect(html).toContain("content: 'Réf. LGR-2026-04812 (suite)'");
    expect(html).toContain("content: counter(page) ' / ' counter(pages)");
    expect(html).toMatch(/@page :first \{[^}]*margin-top: 13mm/u);
    expect(html).toContain('<img class="logo letter-logo" src="data:image/png;base64,');
    expect(html).toContain("font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
    expect(html).not.toContain('{{');
  });
});
