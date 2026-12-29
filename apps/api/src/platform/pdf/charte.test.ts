import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderRecovery, type RecoveryFacts } from '@legarec/documents';
import { charteAssets } from './charte';

const templates = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));
/** Every page of a PDF, React pages of `packages/documents` since the end of Handlebars (15/12/2026); the charte has its own test. */
const documents = fileURLToPath(new URL('../../../../../packages/documents/src/pdf/', import.meta.url));
const pageSources = readdirSync(documents)
  .filter((file) => file.endsWith('.tsx') && file !== 'Charte.tsx')
  .map((file) => ({ file, text: readFileSync(join(documents, file), 'utf8') }));

describe('the charte of the documents (models of the cabinet, 06/12/2026)', () => {
  it('embeds the logo of the media kit as it is, Poppins 400, 500 and 700, and Roboto Bold for the titles, its only fonts', () => {
    const brand = charteAssets(templates);
    expect(Object.keys(brand)).toEqual(['logo', 'poppins400', 'poppins500', 'poppins700', 'roboto700']);
    expect(readdirSync(join(templates, 'charte')).filter((file) => /\.woff2?$/u.test(file))).toEqual([
      'poppins-latin-400-normal.woff2',
      'poppins-latin-500-normal.woff2',
      'poppins-latin-700-normal.woff',
      'roboto-latin-700-normal.woff',
    ]);
    const logo = readFileSync(fileURLToPath(new URL('../../../../../infra/media/marque/legarec-logo-horizontal-couleur.png', import.meta.url)));
    expect(brand.logo).toBe(`data:image/png;base64,${logo.toString('base64')}`);
    for (const font of [brand.poppins400, brand.poppins500]) expect(font).toMatch(/^data:font\/woff2;base64,d09GMg/u);
    // The bold of the models, a WOFF (« wOFF »), under the licence of Poppins already joined.
    expect(brand.poppins700).toMatch(/^data:font\/woff;base64,d09GRg/u);
    expect(readFileSync(join(templates, 'charte', 'LICENSE-Poppins.txt'), 'utf8')).toContain('Poppins-Bold.ttf');
    expect(brand.roboto700).toMatch(/^data:font\/woff;base64,d09GRg/u);
    expect(readFileSync(join(templates, 'charte', 'LICENSE-Roboto.txt'), 'utf8')).toContain('Apache License');
  });

  it('runs nothing and fetches nothing, never offers a card and never writes a value of the firm', () => {
    for (const { file, text } of pageSources) {
      expect(text, file).not.toMatch(/<script|https?:\/\/|url\((?!'\$\{(?:logo|assets\.\w+)\})/iu);
      expect(text, file).not.toMatch(/carte bancaire|par carte|\bCB\b/iu);
      // The address, the RCS, the bank and the contacts of the firm come from Paramètres › Cabinet.
      expect(text, file).not.toMatch(/Monge|FR76|RCS Paris|@legarec\.fr|01 87 88 02 98|CCBP/iu);
    }
  });

  it('never colours a text with the gold, kept for the rules', () => {
    for (const { file, text } of pageSources) expect(text, file).not.toMatch(/(?<![-\w])color:\s*(?:#FCBE03|var\(--gold\))/iu);
  });

  it('is the head of every page of a PDF, which carries the logo of the kit', () => {
    // No page of a PDF is written in Handlebars any more (15/12/2026).
    expect(readdirSync(templates).filter((file) => file.endsWith('.hbs'))).toEqual([]);
    // Each page holds the charte, and the logo of the kit, alone or beside the firm.
    const parts = pageSources.find((item) => item.file === 'parts.tsx')!.text;
    expect(parts).toContain('<Charte assets={assets} />');
    expect(parts).toMatch(/<img className="logo" src=\{assets\.logo\}/u);
    expect(parts).toContain('<DocHead assets={assets} kind={kind} subtitle={subtitle} />');
    const pages = pageSources.filter((item) => item.file !== 'parts.tsx');
    expect(pages.map((item) => item.file)).toEqual([
      'BillingPage.tsx',
      'CaseStatement.tsx',
      'CreditorFile.tsx',
      'Letter.tsx',
      'PaymentPlan.tsx',
      'Receipt.tsx',
      'Report.tsx',
      'Rib.tsx',
      'Statement.tsx',
    ]);
    for (const { file, text } of pages) {
      expect(text, file).toMatch(/<FirmDocument\s|<PdfPage |<Charte assets=\{assets\} \/>/u);
      expect(text, file).toMatch(/<FirmDocument\s|<DocHead\s|<img className="logo[^"]*" src=\{assets\.logo\}/u);
      expect(text, file).not.toMatch(/font-family:\s*(?:Arial|'Lora')/u);
    }
  });

  /** A letter or an e-mail of the recovery, its mentions as they are printed. */
  const facts = (more: Partial<RecoveryFacts> = {}): RecoveryFacts => ({
    kind: 'LETTER',
    zones: { objet: 'Mise en demeure', corps: 'Madame, Monsieur,' },
    values: {
      'cabinet.nom': 'LEGAREC',
      'cabinet.adresse': '18 rue de la Paix, 75002 Paris',
      'cabinet.siren': '123 456 789',
      'cabinet.titulaire': 'LEGAREC',
      'cabinet.ordre_cheques': 'LEGAREC',
      'cabinet.adresse_cheques': '18 rue de la Paix, 75002 Paris',
      'creancier.nom': 'Matériaux Delta',
      'dossier.reference': 'LGR-2026-04812',
      'creance.principal': '48 200.00 €',
      'creance.interets': '0.00 €',
      'creance.indemnites': '40.00 €',
      'paiement.iban': 'FR76 3000 6000 0112 3456 7890 189',
      'paiement.lien': 'paiement.legarec.fr',
    },
    mode: 'Courrier simple',
    address: ['14 rue des Forges', '69007 Lyon'],
    invoices: [],
    reference: 'LGR-2026-04812',
    ...more,
  });
  const assets = charteAssets(templates);

  it('lays an e-mail of Modèles on the React Email layout of the firm, with the mentions of a letter (19/12/2026)', () => {
    const { html } = renderRecovery(facts({ kind: 'EMAIL', mode: 'E-mail' }), assets);
    expect(html).toContain('<!--[if mso]>');
    // The name of the firm in its header, no picture (26/12/2026, request of the user).
    expect(html).toMatch(/Poppins[^>]*>LEGAREC</u);
    expect(html).not.toContain('<img');
    for (const said of [
      'DÉTAIL DE LA CRÉANCE',
      'Moyens de paiement',
      'FR76 3000 6000 0112 3456 7890 189',
      'pour le compte de',
      'article L111-8',
      'LGR-2026-04812',
    ])
      expect(html, said).toContain(said);
    // Cheque and transfer only: never a button to pay.
    expect(html).not.toMatch(/>\s*Payer\s*</u);
  });

  it('prints the legal identity of the firm at the foot of every page, whatever is typed in it', () => {
    const values = { ...facts().values, 'cabinet.forme': 'SARL au capital de 100 €', 'cabinet.rcs': 'RCS Paris 123 456 789' };
    const said = renderRecovery(facts({ values }), assets).html;
    // Three columns (models of 29/12/2026): who it is and where, its contacts, its legal form and its RCS.
    expect(said).toContain("content: 'LEGAREC · Cabinet de recouvrement\\a 18 rue de la Paix, 75002 Paris'");
    expect(said).toContain("content: 'SARL au capital de 100 \\20ac \\a RCS Paris 123 456 789'");
    // Without its RCS, its SIREN; a character of the style never leaves the text.
    expect(renderRecovery(facts(), assets).html).toContain("content: 'SIREN 123 456 789'");
    expect(renderRecovery(facts({ values: { ...values, 'cabinet.forme': "x'} </style><b>" } }), assets).html).not.toContain("x'}");
  });

  it('signs a letter, never an e-mail', () => {
    const email = renderRecovery(facts({ kind: 'EMAIL' }), assets).html;
    const letter = renderRecovery(facts(), assets).html;
    expect(email).not.toContain('Service recouvrement');
    expect(letter).toContain('Service recouvrement');
    // Under the text, its table and its payment; the law after it (models of 29/12/2026).
    expect(letter.indexOf('Détail de la créance')).toBeLessThan(letter.indexOf('Par chèque'));
    expect(letter.indexOf('Par chèque')).toBeLessThan(letter.indexOf('Service recouvrement'));
    expect(letter.indexOf('Service recouvrement')).toBeLessThan(letter.indexOf('Rappel légal'));
    // Without an image, the logo alone; with that of the Directeur signataire (question 308), under « Pour le cabinet … ».
    expect(letter).not.toContain('<img class="signed"');
    const image = 'data:image/png;base64,iVBORw0KGgo=';
    const signed = renderRecovery(facts({ signature: image }), assets).html;
    expect(signed).toContain(`<img class="signed" src="${image}" alt="Signature"/>`);
    expect(signed.indexOf('Pour le cabinet LEGAREC')).toBeLessThan(signed.indexOf('<img class="signed"'));
    expect(signed.indexOf('<img class="signed"')).toBeLessThan(signed.indexOf('Service recouvrement'));
    // Anything else than an image given by the API is never drawn.
    for (const forged of ['https://exemple.test/s.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/png;base64,x" onerror="1'])
      expect(renderRecovery(facts({ signature: forged }), assets).html).not.toContain('<img class="signed"');
  });

  it('numbers the pages from the second on, with the reference of the case, and lays the logo on the first', () => {
    const { html } = renderRecovery(facts({ reference: 'LGR-2026-04812"} *{' }), assets);
    expect(html).toContain("content: 'Réf. LGR-2026-04812 (suite) · ' counter(page) ' / ' counter(pages)");
    // The first page at the places of the window envelope (17/12/2026): no margin at its top, the blocks placed from its corner.
    expect(html).toMatch(/@page :first \{[^}]*margin: 0 0 18mm/u);
    expect(html).toContain('<img class="logo letter-logo" src="data:image/png;base64,');
    expect(html).toContain("font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
    expect(html).not.toContain('{{');
  });
});
