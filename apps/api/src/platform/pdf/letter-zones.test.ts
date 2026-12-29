import { TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { DocHead, ENVELOPE, PdfPage, renderPage, renderRecovery, type RecoveryFacts } from '@legarec/documents';
import { chromium, type Browser } from 'playwright';
import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { qrCodeSvg, transferQrSvg } from '../../letters/transferQr';
import { PDF_TEMPLATES_DIR } from '../../modules/templates/engine';
import { charteAssets } from './charte';
import { PdfRenderer } from './pdf';

/**
 * The first page of a letter in the window envelope of the provider (MySendingBox, « Zones_Adresses », 17/12/2026), measured
 * in the real Chromium: the mode of sending and the whole address inside the recipient window and nothing else there, the
 * logo and the return address inside the sender window and nothing else around it, nothing in the margin of 6 mm.
 */
const assets = charteAssets(PDF_TEMPLATES_DIR);
const values: Record<string, string> = {
  'cabinet.nom': 'LEGAREC',
  'cabinet.adresse': '18 rue de la Paix, 75002 Paris',
  'cabinet.siren': '123 456 789',
  'cabinet.telephone': '01 23 45 67 89',
  'cabinet.email': 'contact@cabinet.test',
  'cabinet.ville': 'Paris',
  'cabinet.titulaire': 'LEGAREC',
  'cabinet.ordre_cheques': 'LEGAREC',
  'cabinet.adresse_cheques': '18 rue de la Paix, 75002 Paris',
  'cabinet.forme': 'SARL au capital de 100 €',
  'cabinet.rcs': 'RCS Paris 123 456 789',
  'creancier.nom': 'Matériaux Delta',
  'creancier.adresse': '12 rue du Port, 13002 Marseille',
  'creancier.siren': '812 345 678',
  'echeancier.mensualites': '12',
  'dossier.reference': 'LGR-2026-04812',
  'dossier.gestionnaire': 'Camille Laurent',
  'date.jour': '17 décembre 2026',
  'creance.principal': '48 200.00 €',
  'creance.interets': '1 128.40 €',
  'creance.indemnites': '400.00 €',
  'paiement.iban': 'FR76 3000 6000 0112 3456 7890 189',
  'paiement.lien': 'paiement.legarec.fr',
  'dossier.premier_courrier_reference': 'LR-2026-0001',
  'dossier.premier_courrier_date': '2 novembre 2026',
  'creance.factures': 'F-2026-0700 à F-2026-0709',
  'creance.total': '49 728.40 €',
  'date.limite': '25 décembre 2026',
};
const SHORT = { name: 'Bâtiplus SAS', contact: '', address: ['14 rue des Forges', '69007 Lyon'] };
const LONG = {
  // 60 characters, a contact, and the three lines of street the post takes, then the postal code and the city.
  name: 'Société Coopérative de Construction et de Rénovation du Rhône',
  contact: 'À l’attention de Madame Anne-Sophie Delacroix-Montaigne',
  address: ['Bâtiment C, 3e étage', 'Zone industrielle des Grandes Terres', '128 avenue du Général de Gaulle Prolongée', '69007 Lyon Cedex 07'],
};
/** The formal notice of the catalogue, with the words of the cabinet's model (17/12/2026). */
const demeure = TEMPLATE_CATALOGUE.find((item) => item.id === 'demeure')!;
const zones = Object.fromEntries(demeure.zones.map((zone) => [zone.name, zone.text]));
/** The transfer QR code of the letter, as it leaves when the BIC of the dedicated account is typed (07/12/2026). */
const qr = await transferQrSvg({ holder: 'LEGAREC', iban: 'FR7630006000011234567890189', bic: 'AGRIFRPP', cents: 4_972_840, reference: 'LGR-2026-04812' });
const facts = (who: typeof SHORT, invoices: number): RecoveryFacts => ({
  kind: 'LETTER',
  zones,
  values: { ...values, 'debiteur.raison_sociale': who.name, 'debiteur.contact': who.contact },
  mode: 'Lettre recommandée avec accusé de réception',
  address: who.address,
  invoices: Array.from({ length: invoices }, (_, index) => ({
    numero: `F-2026-${String(700 + index).padStart(4, '0')}`,
    date: '14/08/2026',
    echeance: '14/09/2026',
    montant: '4 820.00 €',
  })),
  reference: 'LGR-2026-04812',
  qr,
  title: 'Mise en demeure',
});

/** A blank image of 300 × 100 pixels. */
const PNG_3_BY_1 =
  'iVBORw0KGgoAAAANSUhEUgAAASwAAABkCAAAAAAZalIcAAAAnUlEQVR42u3QMQEAAAwCIPuX1gr79kAEUs6iQJYsWbJkyVIgS5YsWbJkKZAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJYsWbJkyVIgS5YsWbJkKZAlS5YsWbIUyJIlS5YsWQpkyZIlS5YsBbJkyZIlS5YCWbJkyZIlS4EsWbJkyZKlQJasbwMtw8Gd7V+EwwAAAABJRU5ErkJggg==';

interface Box {
  what: string;
  inWindow: boolean;
  inSender: boolean;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

/**
 * Run in the page (the API is built without the types of the DOM, so it is written as a script): every printed thing, in
 * millimetres from the corner of the page.
 */
const MEASURE = `(() => {
  const mm = (px) => (px * 25.4) / 96;
  const boxes = [];
  const add = (element, what, rect) => {
    if (rect.width === 0 || rect.height === 0) return;
    boxes.push({ what, inWindow: !!element.closest('.window'), inSender: !!element.closest('.sender-window'), x1: mm(rect.left), y1: mm(rect.top), x2: mm(rect.right), y2: mm(rect.bottom) });
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent.trim() || !node.parentElement) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) add(node.parentElement, node.textContent.trim().slice(0, 80), rect);
  }
  for (const element of Array.from(document.body.querySelectorAll('*'))) {
    const style = getComputedStyle(element);
    const drawn = element instanceof HTMLImageElement || element instanceof SVGSVGElement || style.backgroundColor !== 'rgba(0, 0, 0, 0)' ||
      style.backgroundImage !== 'none' || ['top', 'right', 'bottom', 'left'].some((side) => style.getPropertyValue('border-' + side + '-style') !== 'none');
    if (drawn) add(element, '<' + element.tagName.toLowerCase() + ' class="' + (element.getAttribute('class') || '') + '">', element.getBoundingClientRect());
  }
  return boxes;
})()`;

/**
 * Every printed thing of the page, in millimetres from its corner: each line of text, each image, each element that draws
 * a background or a border. The first page of a letter has no margin at its top nor on its sides (the body has them), so
 * that what the screen lays out at 210 mm is where the print puts it.
 */
async function measure(browser: Browser, html: string): Promise<Box[]> {
  const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
  try {
    await page.emulateMedia({ media: 'print' });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate('document.fonts.ready');
    return await page.evaluate<Box[]>(MEASURE);
  } finally {
    await page.close();
  }
}

const meets = (box: Box, zone: { left: number; top: number; width: number; height: number }) =>
  box.x2 > zone.left && box.x1 < zone.left + zone.width && box.y2 > zone.top && box.y1 < zone.top + zone.height;
/** Inside, to the hundredth of a millimetre the browser rounds to. */
const EPSILON = 0.01;
const within = (box: Box, zone: { left: number; top: number; width: number; height: number }) =>
  box.x1 >= zone.left - EPSILON && box.x2 <= zone.left + zone.width + EPSILON && box.y1 >= zone.top - EPSILON && box.y2 <= zone.top + zone.height + EPSILON;
/** The area around the sender window that a double window envelope may show: 5 mm on each side. */
const AROUND_SENDER = { left: ENVELOPE.sender.left - 5, top: ENVELOPE.sender.top - 5, width: ENVELOPE.sender.width + 10, height: ENVELOPE.sender.height + 10 };
/** The first page of A4 down to its margin at the bottom (13 mm, where the identity of the firm is printed). */
const FIRST_PAGE_BOTTOM = 297 - 13;

describe('a letter in the window envelope', () => {
  let browser: Browser;
  const renderer = new PdfRenderer();
  beforeAll(async () => {
    browser = await chromium.launch({ args: ['--disable-dev-shm-usage'] });
  });
  afterAll(async () => {
    await browser.close();
    await renderer.close();
  });

  for (const [label, who] of [
    ['short', SHORT],
    ['long', LONG],
  ] as const)
    for (const invoices of [1, 10, 20])
      it(`keeps each zone to its own with a ${label} address and ${invoices} invoice(s)`, async () => {
        const { html, fits } = renderRecovery(facts(who, invoices), assets);
        expect(fits).toBe(true);
        const boxes = await measure(browser, html);
        const window = boxes.filter((box) => box.inWindow);
        // The mode and every line of the address, and nothing of them outside the window.
        expect(window.map((box) => box.what).join(' ')).toContain('Lettre recommandée avec accusé de réception');
        for (const line of [who.name.slice(0, 20), ...who.address])
          expect(
            window.some((box) => box.what.startsWith(line.slice(0, 20))),
            line,
          ).toBe(true);
        for (const box of window) expect(within(box, ENVELOPE.recipient), JSON.stringify(box)).toBe(true);
        // Nothing else in the window.
        expect(boxes.filter((box) => !box.inWindow && meets(box, ENVELOPE.recipient))).toEqual([]);
        // The logo and the return address in the sender window; nothing else around it.
        const sender = boxes.filter((box) => box.inSender);
        expect(sender.some((box) => box.what.startsWith('<img'))).toBe(true);
        expect(sender.some((box) => box.what.startsWith('LEGAREC · 18 rue de la Paix'))).toBe(true);
        for (const box of sender) expect(within(box, ENVELOPE.sender), JSON.stringify(box)).toBe(true);
        expect(boxes.filter((box) => !box.inSender && meets(box, AROUND_SENDER))).toEqual([]);
        // Nothing in the margin of 6 mm: on the sides of every page, at the top and the bottom of the first.
        for (const box of boxes) {
          expect(box.x1, JSON.stringify(box)).toBeGreaterThanOrEqual(ENVELOPE.margin);
          expect(box.x2, JSON.stringify(box)).toBeLessThanOrEqual(210 - ENVELOPE.margin);
          expect(box.y1, JSON.stringify(box)).toBeGreaterThanOrEqual(ENVELOPE.margin);
        }
        // The PDF itself, from the engine that prints what leaves; up to 10 invoices, one page as the models.
        const pdf = await renderer.render(html);
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        const pages = pdf.toString('latin1').match(/\/Type\s*\/Page[^s]/gu)?.length ?? 0;
        if (invoices <= 10) expect(pages).toBe(1);
        const firstPage = boxes.filter((box) => box.y1 < FIRST_PAGE_BOTTOM);
        expect(firstPage.length).toBeGreaterThan(0);
      });

  const zonesOf = (id: string) => Object.fromEntries(TEMPLATE_CATALOGUE.find((item) => item.id === id)!.zones.map((zone) => [zone.name, zone.text]));
  const pagesOf = async (html: string) => (await renderer.render(html)).toString('latin1').match(/\/Type\s*\/Page[^s]/gu)?.length ?? 0;
  for (const count of [1, 4, 6, 7, 12])
    it(`proposes a plan of ${count} installment(s) on one page, its zones kept (19/12/2026)`, async () => {
      const signQr = await qrCodeSvg('https://paiement.legarec.fr/espace/echeancier');
      const installments = Array.from({ length: count }, (_, at) => ({
        dueOn: `05/${String(at + 1).padStart(2, '0')}/2027`,
        amount: '4 144.03 €',
        left: '45 584.37 €',
      }));
      const { html, missing } = renderRecovery(
        {
          ...facts(SHORT, 3),
          zones: zonesOf('echeancier'),
          mode: 'Courrier simple',
          title: 'Proposition d’échéancier',
          plan: { total: '49 728.40 €', installments, qr: signQr },
        },
        assets,
      );
      expect(missing).toEqual([]);
      expect(html).toContain('Signer en ligne');
      expect(html).toContain(`${count} / ${count}`);
      // The claim stays told sum by sum (article R. 124-4), without the table of its invoices.
      expect(html).toContain('principal 48 200.00 €, intérêts 1 128.40 €, indemnités forfaitaires et accessoires 400.00 €');
      expect(html).not.toContain('Détail de la créance');
      const boxes = await measure(browser, html);
      expect(boxes.filter((box) => !box.inWindow && meets(box, ENVELOPE.recipient))).toEqual([]);
      for (const box of boxes) expect(box.x2, JSON.stringify(box)).toBeLessThanOrEqual(210 - ENVELOPE.margin);
      expect(await pagesOf(html)).toBe(1);
    });

  for (const count of [1, 6, 12])
    it(`certifies ${count} payment(s) on one page, and asks for nothing any more (19/12/2026)`, async () => {
      const payments = Array.from({ length: count }, (_, at) => ({
        on: `05/${String(at + 1).padStart(2, '0')}/2026`,
        method: 'Virement',
        amount: '4 144.03 €',
      }));
      const { html, missing } = renderRecovery(
        {
          ...facts(LONG, 3),
          zones: zonesOf('attestation'),
          mode: 'Courrier simple',
          title: 'Attestation de solde',
          settlement: { total: '49 728.40 €', settledOn: '05/12/2026', payments },
        },
        assets,
      );
      expect(missing).toEqual([]);
      expect(html).toContain('Détail des règlements reçus');
      // Neither an account, a QR code, a claim nor the legal reminder of a collection.
      for (const said of ['Par virement', 'FR76', 'aria-label="QR code', 'Détail de la créance', 'L111-8']) expect(html, said).not.toContain(said);
      expect(await pagesOf(html)).toBe(1);
    });

  // The image of the signature as the firm puts it, wide enough to take its whole height (29/12/2026).
  const signature = `data:image/png;base64,${PNG_3_BY_1}`;
  for (const id of ['amiable', 'ferme', 'demeure'])
    it(`signs « ${id} » after the payment and before the legal reminder, 10 invoices on one page`, async () => {
      const { html } = renderRecovery({ ...facts(SHORT, 10), zones: zonesOf(id), signature }, assets);
      const boxes = await measure(browser, html);
      const top = (said: string) => boxes.find((box) => box.what.startsWith(said))!.y1;
      expect(top('Pour le cabinet')).toBeGreaterThan(top('Par chèque'));
      expect(top('Service recouvrement')).toBeLessThan(top('Rappel légal'));
      expect(await pagesOf(html)).toBe(1);
    });

  it('keeps the logo of a document at its place, whatever its title (29/12/2026)', async () => {
    for (const kind of ['RIB', 'Échéancier de paiement', 'Convention de recouvrement amiable']) {
      const head = createElement(DocHead, { assets, kind, subtitle: 'Recouvrement amiable' });
      const boxes = await measure(browser, renderPage(createElement(PdfPage, { title: kind, assets, css: '', children: head })));
      const logo = boxes.find((box) => box.what.startsWith('<img'))!;
      expect(
        [logo.x1, logo.y1, logo.x2].map((value) => Math.round(value * 10) / 10),
        kind,
      ).toEqual([0, 0, 50]);
    }
  });

  it('refuses an address that would not hold in the window even at 7.5 pt', () => {
    const tooLong = { ...LONG, name: `${LONG.name} ${LONG.name} ${LONG.name} ${LONG.name}`, contact: `${LONG.contact} ${LONG.contact}` };
    expect(renderRecovery(facts(tooLong, 1), assets).fits).toBe(false);
    expect(renderRecovery({ ...facts(tooLong, 1), kind: 'EMAIL' }, assets).fits).toBe(true);
  });
});
