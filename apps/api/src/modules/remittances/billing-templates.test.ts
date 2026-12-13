import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { billingTemplates, billingView, type BillingPrint } from './billing-pdf.jobs';
import { commercialView, type CommercialPrint } from './commercial-pdf';

const templates = fileURLToPath(new URL('../../../templates/pdf/', import.meta.url));
const render = billingTemplates(templates);
const FIRM = {
  name: 'LEGAREC',
  address: '10 rue de la Paix, 75002 Paris',
  phone: '01 23 45 67 89',
  siren: '732829007',
  vat: 'FR44732829007',
  rcs: 'RCS Paris 732 829 007',
  legalForm: 'SAS au capital de 10 000 €',
  lateRate: 'trois fois le taux d’intérêt légal',
};
const client = {
  name: 'Imprimerie',
  legalName: 'Imprimerie SAS',
  address: '3 quai Rambaud',
  postalCode: '69002',
  city: 'Lyon',
  siren: '401999001',
  vatNumber: null,
};
const invoice: BillingPrint = {
  id: 'x',
  kind: 'INVOICE',
  number: 'FA-2026-0012',
  issuedOn: '2026-11-15',
  dueOn: null,
  net: 17_000,
  vat: 3_400,
  gross: 20_400,
  reason: null,
  followUp: null,
  snapshot: null,
  client,
  corrected: null,
  settledOn: null,
  settledBy: null,
  coversUntil: '2026-11-14',
  lines: [{ label: 'Honoraires de recouvrement', net: 17_000, vat: 3_400, gross: 20_400 }],
};
const offer: CommercialPrint = {
  id: 'y',
  kind: 'QUOTE',
  templateId: 'amiable',
  number: 'DE-2026-0004',
  issuedOn: '2026-12-01',
  validUntil: '2026-12-31',
  net: 50_000,
  vat: 10_000,
  gross: 60_000,
  snapshot: { firm: {}, client: { ...client, signer: 'Jeanne Martin' } },
  terms: [],
  decision: null,
  decidedOn: null,
  creditorId: null,
  lines: [{ label: 'Recouvrement amiable', net: 50_000, vat: 10_000, gross: 60_000 }],
};
/** The text of a page, without its tags, its styles and the data of its fonts and logo. */
const text = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/gu, '')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/\s+/gu, ' ');

describe('the documents of Facturation at the charte of the cabinet (models of 06/12/2026)', () => {
  it('prints an invoice with the logo, its band, the two parties, the net to pay and its payment, never an account', () => {
    const html = render.invoice(billingView(invoice, FIRM));
    expect(html).toContain('<img class="logo" src="data:image/png;base64,');
    expect(html).toContain("font-weight: 700; font-style: normal; src: url('data:font/woff;base64,");
    expect(html).toContain("@bottom-right { content: counter(page) ' / ' counter(pages);");
    const printed = text(html);
    expect(printed).toMatch(/N° de facture FA-2026-0012 Date d’émission 15\/11\/2026/u);
    expect(printed).toMatch(/Émetteur LEGAREC Cabinet de recouvrement amiable 10 rue de la Paix, 75002 Paris/u);
    expect(printed).toMatch(/Client Imprimerie SAS 3 quai Rambaud 69002 Lyon SIREN 401 999 001/u);
    expect(printed).toContain('Commission sur les sommes encaissées pour votre compte jusqu’au 14/11/2026.');
    expect(printed).toMatch(/Net à payer TTC 204\.00/u);
    expect(printed).toMatch(/Règlement Paiement à 30 jours, ou par déduction du reversement\./u);
    expect(printed).toContain('LEGAREC, SAS au capital de 10 000 €. RCS Paris 732 829 007');
    expect(printed).not.toMatch(/IBAN|BIC|Facture corrigée/u);
    expect(html).not.toContain('{{');
  });

  it('prints a credit note with the invoice it corrects, its total and its follow-up, without terms of payment', () => {
    const credit = billingView(
      {
        ...invoice,
        kind: 'CREDIT_NOTE',
        number: 'AV-2026-0003',
        coversUntil: null,
        reason: 'Erreur de taux',
        followUp: 'DEDUCTED',
        corrected: { number: 'FA-2026-0012', issuedOn: '2026-11-15' },
      },
      FIRM,
    );
    const printed = text(render.invoice(credit));
    expect(printed).toMatch(/Avoir N° d’avoir AV-2026-0003 Date d’émission 15\/11\/2026 Facture corrigée n° FA-2026-0012 du 15\/11\/2026/u);
    expect(printed).toMatch(/Total de l’avoir TTC 204\.00/u);
    expect(printed).toContain('Motif : Erreur de taux Montant déduit de la facture FA-2026-0012.');
    expect(printed).not.toMatch(/Règlement|Paiement à 30 jours|Net à payer/u);
  });

  it('prints a quote with its validity, its detail, its conditions and « Bon pour accord » after the box of the firm', () => {
    const printed = text(render.offer(commercialView(offer, FIRM)));
    expect(printed).toMatch(/Devis N° de devis DE-2026-0004 Date d’émission 01\/12\/2026 Valable jusqu’au 31\/12\/2026/u);
    expect(printed).toContain('Objet : Recouvrement amiable');
    expect(printed).toMatch(/Détail de la prestation .* Total TTC 600\.00/u);
    expect(printed).toMatch(/Conditions Devis valable 30 jours, jusqu’au 31\/12\/2026\. Bon pour accord : retour du devis daté et signé\./u);
    expect(printed).toMatch(/Pour LEGAREC Date et signature Bon pour accord, pour le client Jeanne Martin Date et signature/u);
    expect(printed).not.toMatch(/IBAN|Article/u);
  });

  it('prints a contract with its articles numbered by the page and the boxes of both parties', () => {
    const html = render.offer(
      commercialView(
        {
          ...offer,
          kind: 'CONTRACT',
          templateId: 'convention',
          number: 'CT-2026-0002',
          validUntil: null,
          net: null,
          vat: null,
          gross: null,
          lines: [],
          decision: 'SIGNED',
          decidedOn: '2026-12-03',
        },
        FIRM,
      ),
    );
    expect(html).toContain("content: 'Article ' counter(article) ' – ';");
    expect(html).toContain('<h3>Objet</h3>');
    const printed = text(html);
    expect(printed).toMatch(/Contrat N° de contrat CT-2026-0002 Date d’émission 01\/12\/2026 Cabinet LEGAREC/u);
    expect(printed).toContain('Créancier Imprimerie SAS');
    expect(printed).toContain('Objet : Convention de recouvrement amiable entre LEGAREC et Imprimerie SAS');
    expect(printed).toMatch(/Rémunération Commission de .* Données personnelles Le cabinet traite/u);
    expect(printed).toContain('Contrat signé le 03/12/2026.');
    expect(printed).toMatch(/Pour LEGAREC Date et signature Pour le créancier Jeanne Martin Date et signature/u);
    expect(printed).not.toMatch(/Total TTC|Valable jusqu’au|Conditions/u);
  });
});
