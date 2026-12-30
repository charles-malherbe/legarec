import { checkTextTemplate } from '@legarec/contracts';
import { catalogueZones, specOf, storedSource, TEMPLATE_CATALOGUE } from '@legarec/contracts/templateCatalogue';
import { describe, expect, it } from 'vitest';
import { PDF_TEMPLATES_DIR, TemplateEngine } from '../templates/engine';
import { billingFields } from './billing-fields';
import { billingPage, billingView, type BillingPrint } from './billing-pdf.jobs';
import { commercialView, type CommercialPrint } from './commercial-pdf';
import { legacyBillingPage, legacyCatalogueSource } from './legacy-billing';

const engine = new TemplateEngine(PDF_TEMPLATES_DIR);
const render = {
  invoice: (print: BillingPrint) => billingPage(engine, { print }, FIRM),
  offer: (offer: CommercialPrint) => billingPage(engine, { offer }, FIRM),
};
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
  template: null,
};
const offer: CommercialPrint = {
  id: 'y',
  kind: 'QUOTE',
  templateId: 'amiable',
  topic: null,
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
  template: null,
};
/** The text of a page, without its tags, its styles and the data of its fonts and logo. */
const text = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/gu, '')
    .replace(/<title>[\s\S]*?<\/title>/gu, '')
    .replace(/<[^>]+>/gu, ' ')
    .replace(/&#x27;/gu, "'")
    .replace(/&amp;/gu, '&')
    .replace(/\s+/gu, ' ')
    .trim();

describe('the documents of Facturation at the charte of the cabinet (models of 06/12/2026)', () => {
  it('prints an invoice with the logo, its band, the two parties, the net to pay and its payment, never an account', () => {
    const html = render.invoice(invoice);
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
    expect(printed).toMatch(/TVA intracommunautaire FR[ 0-9]+ SAS au capital de 10 000 €\. RCS Paris 732 829 007/u);
    expect(printed).not.toMatch(/IBAN|BIC|Facture corrigée/u);
    expect(html).not.toContain('{{');
  });

  it('prints a credit note with the invoice it corrects, its total and its follow-up, without terms of payment', () => {
    const printed = text(
      render.invoice({
        ...invoice,
        kind: 'CREDIT_NOTE',
        number: 'AV-2026-0003',
        coversUntil: null,
        reason: 'Erreur de taux',
        followUp: 'DEDUCTED',
        corrected: { number: 'FA-2026-0012', issuedOn: '2026-11-15' },
      }),
    );
    expect(printed).toMatch(/Avoir N° d’avoir AV-2026-0003 Date d’émission 15\/11\/2026 Facture corrigée n° FA-2026-0012 du 15\/11\/2026/u);
    expect(printed).toMatch(/Total de l’avoir TTC 204\.00/u);
    expect(printed).toContain('Motif : Erreur de taux Montant déduit de la facture FA-2026-0012.');
    expect(printed).not.toMatch(/Règlement|Paiement à 30 jours|Net à payer/u);
  });

  it('prints a credit note issued since 30/12/2026 as the model of the cabinet: its reason first, its follow-up under « Règlement »', () => {
    const printed = text(
      render.invoice({
        ...invoice,
        kind: 'CREDIT_NOTE',
        number: 'AV-2026-0004',
        issuedOn: '2026-12-30',
        coversUntil: null,
        reason: 'Erreur de taux',
        followUp: 'DEDUCTED',
        corrected: { number: 'FA-2026-0012', issuedOn: '2026-11-15' },
      }),
    );
    expect(printed).toMatch(
      /^Avoir Prestation de services N° d’avoir AV-2026-0004 Date d’émission 30\/12\/2026 Facture d’origine n° FA-2026-0012 du 15\/11\/2026/u,
    );
    expect(printed).toMatch(/Motif de l’avoir : Erreur de taux Nature de l’opération : prestation de services .*Total de l’avoir TTC/u);
    expect(printed).toMatch(/Total de l’avoir TTC 204\.00 € Règlement Le montant de cet avoir est déduit de la facture FA-2026-0012\./u);
    expect(printed).not.toMatch(/IBAN|Paiement à 30 jours/u);
  });

  it('prints a quote with its validity, its detail, its conditions and « Bon pour accord » after the box of the firm', () => {
    const printed = text(render.offer(offer));
    expect(printed).toMatch(/^Devis Proposition chiffrée N° de devis DE-2026-0004 Date d’émission 01\/12\/2026 Valable jusqu’au 31\/12\/2026/u);
    expect(printed).toContain('Objet : Recouvrement amiable');
    expect(printed).toMatch(/Détail de la prestation .* Total TTC 600\.00/u);
    expect(printed).toMatch(/Conditions Devis valable 30 jours, jusqu’au 31\/12\/2026\. Bon pour accord : retour du devis daté et signé\./u);
    expect(printed).toMatch(/Pour LEGAREC Date et signature Bon pour accord, pour le client Jeanne Martin Date et signature/u);
    expect(printed).not.toMatch(/IBAN|Article/u);
  });

  it('follows the models of 29/12/2026 since 31/12/2026: the band, the terms one by one, the firm at the foot of each page', () => {
    const html = render.invoice({ ...invoice, issuedOn: '2026-12-31' });
    const printed = text(html);
    expect(html).toContain("content: 'Page ' counter(page) ' / ' counter(pages)");
    // The address and the phone are in the frame of the firm, once: the foot says its site (models of 30/12/2026).
    const foot = /@bottom-left \{ content: '([^']+)'/u.exec(html)?.[1];
    expect(foot).toMatch(/^LEGAREC · .*www\.legarec\.fr$/u);
    expect(foot).not.toMatch(/\d{5} |0\d \d\d \d\d/u);
    expect(html).toContain('<li>Paiement à 30 jours, ou par déduction du reversement.</li>');
    expect(printed).toMatch(/Date d’émission 31\/12\/2026 Période de la prestation jusqu’au/u);
    expect(printed).toContain('Nature de l’opération : prestation de services');
    expect(printed).not.toMatch(/IBAN|BIC|TVA d’après les débits/u);
    const quote = text(render.offer({ ...offer, issuedOn: '2026-12-31' }));
    expect(quote).toMatch(/^Devis Proposition chiffrée N° de devis DE-2026-0004 Date 31\/12\/2026 Valable jusqu’au/u);
    const contract = text(
      render.offer({ ...offer, kind: 'CONTRACT', templateId: 'convention', issuedOn: '2026-12-31', validUntil: null, lines: [], terms: [] }),
    );
    expect(contract).toMatch(/^Convention De recouvrement amiable de créances Référence .* Entre les soussignés : Le mandataire LEGAREC/u);
    expect(contract).toContain('Il a été convenu ce qui suit.');
    // One issued the day before reprints as it left.
    expect(render.invoice({ ...invoice, issuedOn: '2026-12-30' })).not.toContain("content: 'Page '");
  });

  it('prints a contract with its articles numbered by the page and the boxes of both parties', () => {
    const html = render.offer({
      ...offer,
      kind: 'CONTRACT',
      templateId: 'convention',
      number: 'CT-2026-0002',
      validUntil: null,
      net: null,
      vat: null,
      gross: null,
      lines: [],
      terms: [
        { id: 'rate', label: 'Taux de commission', value: '8 % HT' },
        { id: 'fee', label: 'Frais d’ouverture par dossier', value: '15 € HT' },
      ],
      decision: 'SIGNED',
      decidedOn: '2026-12-03',
    });
    expect(html).toContain("content: 'Article ' counter(article) ' – ';");
    expect(html).toContain('<h3>Objet</h3>');
    const printed = text(html);
    expect(printed).toMatch(/^Contrat Recouvrement amiable de créances N° de contrat CT-2026-0002 Date d’émission 01\/12\/2026 Cabinet LEGAREC/u);
    expect(printed).toContain('Créancier Imprimerie SAS');
    expect(printed).toContain('Objet : Convention de recouvrement amiable entre LEGAREC et Imprimerie SAS');
    expect(printed).toMatch(
      /Rémunération La rémunération du cabinet est à la charge exclusive du créancier : honoraires de résultat de 8 % HT des sommes effectivement encaissées, et frais fixes de 15 € HT par dossier\. .* Données personnelles Chaque partie respecte le règlement général sur la protection des données\./u,
    );
    expect(printed).toContain('Contrat signé le 03/12/2026.');
    expect(printed).toMatch(/Pour LEGAREC Date et signature Pour le créancier Jeanne Martin Date et signature/u);
    expect(printed).not.toMatch(/Total TTC|Valable jusqu’au|Conditions/u);
  });
});

describe('the templates of Facturation in Paramètres › Modèles (texts since 15/12/2026)', () => {
  const catalogue = (id: string) => TEMPLATE_CATALOGUE.find((item) => item.id === id)!;
  const pinned = (id: string, zones: Record<string, string>) => ({ code: id, source: storedSource(zones), format: 'text' as const });

  it('are words of the firm with the fields of Facturation, their header, lines and mentions fixed, and accepted as an import', () => {
    for (const id of ['fac-com', 'dev-amiable', 'con-convention', 'avoir']) {
      const item = catalogue(id);
      expect(checkTextTemplate(specOf(item), catalogueZones(item)), id).toMatchObject({ accepted: true });
    }
    expect(Object.keys(catalogueZones(catalogue('fac-com')))).toEqual(['commission', 'detail']);
    expect(Object.keys(catalogueZones(catalogue('avoir'))).slice(0, 2)).toEqual(['introduction_avoir', 'detail']);
    expect(Object.keys(catalogueZones(catalogue('dev-amiable')))).toEqual(['objet', 'detail']);
    expect(Object.keys(catalogueZones(catalogue('con-convention')))).toEqual([
      'objet',
      'article_objet',
      'article_remuneration',
      'article_reversements',
      'article_echeanciers',
      'article_duree',
      'article_donnees',
      'mandat',
    ]);
    // A field of the recovery would print empty on an invoice; a list is printed by Legarec, never written.
    const refused = checkTextTemplate(specOf(catalogue('fac-com')), { commission: '{{debiteur.raison_sociale}}', detail: '{{#each lignes}}' });
    expect(refused.checks.filter((check) => check.level === 'ERROR').map((check) => check.label)).toEqual([
      'Champ inconnu dans « Phrase de la commission », ligne 1',
      'Écriture non acceptée dans « Titre du détail », ligne 1',
    ]);
  });

  it('prints the version an invoice kept, never another, and the catalogue for one that kept none', () => {
    const kept = text(
      render.invoice({ ...invoice, template: pinned('fac-com', { ...catalogueZones(catalogue('fac-com')), detail: 'Détail de la commission' }) }),
    );
    expect(kept).toContain('Détail de la commission');
    expect(text(render.invoice(invoice))).not.toContain('Détail de la commission');
    // Each line printed by the page, each value as written.
    expect(kept).toMatch(/Honoraires de recouvrement 170\.00 € 34\.00 € 204\.00 €/u);
  });

  it('prints the quantity, the unit price, the rate and the total before tax once every line has them (26/12/2026)', () => {
    const line = { label: 'Frais d’ouverture', net: 15_000, vat: 3_000, gross: 18_000 };
    const typed = { ...line, quantity: 10, unit: 1_500 };
    const page = (lines: CommercialPrint['lines']) => text(render.offer({ ...offer, net: 15_000, vat: 3_000, gross: 18_000, lines }));
    expect(page([typed])).toMatch(
      /Désignation Qté PU HT TVA Total HT Frais d’ouverture 10 15\.00 € 20 % 150\.00 € Total HT 150\.00 € TVA 20 % 30\.00 € Total TTC 180\.00 €/u,
    );
    expect(page([line])).toMatch(/Désignation Montant HT TVA Montant TTC Frais d’ouverture 150\.00 € 30\.00 € 180\.00 €/u);
  });

  it('prints the same words as the pages of Handlebars did, for an invoice, a credit note, a quote and a contract', () => {
    const contract: CommercialPrint = {
      ...offer,
      kind: 'CONTRACT',
      templateId: 'convention',
      number: 'CT-2026-0002',
      validUntil: null,
      net: null,
      vat: null,
      gross: null,
      lines: [],
      terms: [{ id: 'rate', label: 'Taux de commission', value: '8 % HT' }],
    };
    const credit: BillingPrint = {
      ...invoice,
      kind: 'CREDIT_NOTE',
      coversUntil: null,
      reason: 'Erreur',
      followUp: 'TRANSFER',
      corrected: { number: 'FA-2026-0012', issuedOn: '2026-11-15' },
    };
    const manual: BillingPrint = { ...invoice, coversUntil: null, dueOn: '2026-12-15', settledOn: '2026-12-01', settledBy: 'CHEQUE' };
    const lined: BillingPrint = { ...invoice, lines: [{ label: 'Commission', detail: 'Sommes recouvrées : 1 000.00 €', net: 100, vat: 20, gross: 120 }] };
    // What the charte of the models of the cabinet adds since 17/12/2026: what the document is under its kind; since
    // 19/12/2026 the legal form and the RCS are in the frame of the firm, no longer at the foot of the document.
    const withoutCharte = (printed: string) =>
      printed
        .replace(/ SAS au capital de 10 000 €\. RCS Paris 732 829 007/u, '')
        .replace(/^(Facture|Devis|Contrat) (Prestation de services|Proposition chiffrée|Recouvrement amiable de créances) /u, '$1 ');
    const withoutFoot = (printed: string) => printed.replace(/ LEGAREC, SAS au capital de 10 000 €\. RCS Paris 732 829 007$/u, '');
    for (const print of [invoice, credit, manual, lined]) {
      const legacy = legacyBillingPage(legacyCatalogueSource('fac-com'), billingFields(billingView(print, FIRM)), engine.assets);
      expect(withoutCharte(text(render.invoice(print))), print.number).toBe(withoutFoot(text(legacy)));
    }
    // The words of the articles of the convention as they were written in Handlebars, before those of the cabinet's model.
    const before: Record<string, string> = {
      article_objet: 'Le créancier confie au cabinet le recouvrement amiable de ses factures impayées, transmises par import ou depuis son espace en ligne.',
      article_remuneration:
        'Commission de {{commission.taux}} sur les sommes effectivement encaissées, et frais d’ouverture de {{contrat.frais_ouverture}} par dossier.',
      article_reversements: 'Les sommes encaissées sont reversées chaque mois, déduction faite de la commission, avec un relevé détaillé.',
      article_duree: 'À compter du {{contrat.date_effet}}, pour {{contrat.duree}}, résiliable avec un préavis de {{contrat.preavis}}.',
      article_donnees:
        'Le cabinet traite les données des dossiers en sous-traitant du créancier (article 28 du RGPD), et en responsable du traitement pour sa comptabilité, sa sécurité, son personnel et sa téléphonie.',
    };
    for (const [read, code] of [
      [offer, 'dev-amiable'],
      [contract, 'con-convention'],
    ] as const) {
      const legacy = legacyBillingPage(legacyCatalogueSource(code), billingFields(commercialView(read, FIRM)), engine.assets);
      const zones = { ...catalogueZones(TEMPLATE_CATALOGUE.find((item) => item.id === code)!), ...(code === 'con-convention' ? before : {}) };
      expect(withoutCharte(text(billingPage(engine, { offer: read }, FIRM, { zones }))), code).toBe(withoutFoot(text(legacy)));
    }
  });

  it('owes the 40 € between professionals only: a client without a SIREN reads none', () => {
    expect(text(render.invoice(invoice))).toContain('Indemnité forfaitaire pour frais de recouvrement : 40 €');
    const individual = text(render.invoice({ ...invoice, client: { ...invoice.client, siren: null } }));
    expect(individual).toContain('Pénalités de retard : trois fois le taux d’intérêt légal. Escompte pour paiement anticipé : néant.');
    expect(individual).not.toContain('40 €');
  });

  it('marks each value of the preview with its field, in the words of the firm and in the fixed parts', () => {
    const { html } = engine.billing(
      {
        family: 'INVOICE',
        zones: catalogueZones(catalogue('fac-com')),
        values: { 'document.numero': 'FA-1', 'document.periode': 'jusqu’au 14/11/2026' },
        lines: [{ designation: 'Commission', detail: '', montant_ht: '1.00 €', tva: '0.20 €', montant_ttc: '1.20 €' }],
        bloc: BLOC,
      },
      true,
    );
    expect(html).toContain('<mark class="champ" title="{{document.periode}}">jusqu’au 14/11/2026</mark>');
    expect(html).toContain('<mark class="champ" title="{{document.numero}}">FA-1</mark>');
  });
});
const BLOC = {
  titre: 'Facture',
  numero: 'FA-1',
  libelle_numero: 'N° de facture',
  emetteur: 'Émetteur',
  destinataire: 'Client',
  adresse: [],
  facture: true,
  avoir: false,
  devis: false,
  notes: [],
  conditions: '',
  decisions: [],
  identite: '',
};
