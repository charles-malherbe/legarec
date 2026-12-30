import { PDFDict, PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PdfRenderer } from '../../platform/pdf/pdf';
import { TemplateEngine } from '../templates/engine';
import { billingPdf, billingView, type BillingPrint, type Firm } from './billing-pdf.jobs';
import { FACTUR_X_SINCE, facturXml } from './factur-x';

/** Made up: no value of the firm, no real client. */
const firm: Firm = {
  name: 'Cabinet Exemple',
  address: '1 rue de l’Exemple, 75001 Paris',
  phone: '01 00 00 00 00',
  siren: '900 100 001',
  vat: 'FR12 900 100 001',
  rcs: 'RCS Paris 900 100 001',
  legalForm: 'SAS au capital de 1 000 €',
  lateRate: 'trois fois le taux d’intérêt légal',
};
const client = {
  name: 'Delta',
  legalName: 'Matériaux Delta & Fils',
  address: '12 rue Haute',
  postalCode: '69003',
  city: 'Lyon',
  siren: '401228975',
  vatNumber: 'FR52401228975',
};
const invoice: BillingPrint = {
  id: 'f1',
  kind: 'INVOICE',
  number: 'FA-2027-0001',
  issuedOn: '2027-01-04',
  dueOn: '2027-02-03',
  net: 25_050,
  vat: 5_010,
  gross: 30_060,
  reason: null,
  followUp: null,
  snapshot: null,
  client,
  corrected: null,
  settledOn: null,
  settledBy: null,
  coversUntil: null,
  lines: [
    { label: 'Relances', net: 15_050, vat: 3_010, gross: 18_060, quantity: 3.5, unit: 4_300 },
    { label: 'Ouverture <dossier>', net: 10_000, vat: 2_000, gross: 12_000 },
  ],
  template: null,
};
const credit: BillingPrint = {
  ...invoice,
  id: 'a1',
  kind: 'CREDIT_NOTE',
  number: 'AV-2027-0001',
  dueOn: null,
  net: 10_000,
  vat: 2_000,
  gross: 12_000,
  reason: 'Frais facturés deux fois',
  followUp: 'TRANSFER',
  snapshot: { template: 'avoir' },
  corrected: { number: 'FA-2027-0001', issuedOn: '2027-01-04' },
  lines: [invoice.lines[1]!],
};
const xmlOf = (print: BillingPrint, by = firm) => {
  const view = billingView(print, by);
  return facturXml(print, view.firm, view.terms || view.settlement);
};

describe('the data of an invoice (Factur-X)', () => {
  it('say what the page says, amounts to the cent, with its own characters escaped', () => {
    const xml = xmlOf(invoice)!;
    for (const part of [
      '<ram:ID>FA-2027-0001</ram:ID><ram:TypeCode>380</ram:TypeCode>',
      '<ram:Name>Matériaux Delta &amp; Fils</ram:Name>',
      '<ram:Name>Ouverture &lt;dossier&gt;</ram:Name>',
      '<ram:PostcodeCode>75001</ram:PostcodeCode><ram:LineOne>1 rue de l’Exemple</ram:LineOne><ram:CityName>Paris</ram:CityName>',
      '<ram:ID schemeID="0002">900100001</ram:ID>',
      '<ram:ID schemeID="VA">FR12900100001</ram:ID>',
      '<ram:DueDateDateTime><udt:DateTimeString format="102">20270203</udt:DateTimeString></ram:DueDateDateTime>',
      '<udt:DateTimeString format="102">20270104</udt:DateTimeString>',
      '<ram:GrandTotalAmount>300.60</ram:GrandTotalAmount>',
      '<ram:RateApplicablePercent>20.00</ram:RateApplicablePercent>',
    ])
      expect(xml).toContain(part);
    // 3.5 × 43 € is 150.50 €: the quantity is said.
    expect(xml).toContain('<ram:BilledQuantity unitCode="C62">3.5</ram:BilledQuantity>');
  });
  it('are those of a credit note, with the invoice it corrects', () => {
    const xml = xmlOf(credit)!;
    expect(xml).toContain('<ram:TypeCode>381</ram:TypeCode>');
    expect(xml).toContain('<ram:IssuerAssignedID>FA-2027-0001</ram:IssuerAssignedID>');
    expect(xml).toContain('<ram:Description>Le montant de cet avoir est remboursé par virement.</ram:Description>');
  });
  it('are left out rather than wrong', () => {
    const line = invoice.lines[1]!;
    const alone = { ...invoice, net: 10_000, vat: 2_000, gross: 12_000, lines: [line] };
    expect(xmlOf(alone)).not.toBeNull();
    // Without VAT, with a rate unknown, with lines that do not add up, without the numbers of the firm.
    expect(xmlOf({ ...alone, vat: 0, gross: 10_000, lines: [{ ...line, vat: 0, gross: 10_000 }] })).toBeNull();
    expect(xmlOf({ ...alone, vat: 700, gross: 10_700, lines: [{ ...line, vat: 700, gross: 10_700 }] })).toBeNull();
    expect(xmlOf({ ...alone, net: 11_000, gross: 13_000 })).toBeNull();
    expect(xmlOf(alone, { ...firm, vat: '' })).toBeNull();
  });
});

describe('the PDF of an invoice (Factur-X)', () => {
  it('holds its data, from the day it applies only', async () => {
    const pdf = new PdfRenderer(process.env.CHROMIUM_PATH);
    const engine = new TemplateEngine(join(import.meta.dirname, '../../../templates/pdf'));
    const names = async (bytes: Uint8Array) => {
      const { catalog } = await PDFDocument.load(bytes);
      return {
        files: catalog.lookupMaybe(PDFName.of('Names'), PDFDict)?.has(PDFName.of('EmbeddedFiles')) ?? false,
        intents: catalog.has(PDFName.of('OutputIntents')),
      };
    };
    try {
      const written = await billingPdf(pdf, engine, { print: invoice }, firm);
      expect(await names(written)).toEqual({ files: true, intents: true });
      expect(written.toString('latin1')).toContain('factur-x.xml');
      const other = await billingPdf(pdf, engine, { print: credit }, firm);
      expect(await names(other)).toEqual({ files: true, intents: true });
      expect(await names(await billingPdf(pdf, engine, { print: { ...invoice, issuedOn: '2026-12-30' } }, firm))).toEqual({ files: false, intents: false });
      expect(FACTUR_X_SINCE > '2026-12-30').toBe(true);
      // To check them with a validator of Factur-X: FACTUR_X_OUT=<folder>.
      const out = process.env.FACTUR_X_OUT;
      if (out) {
        mkdirSync(out, { recursive: true });
        writeFileSync(join(out, 'facture.pdf'), written);
        writeFileSync(join(out, 'avoir.pdf'), other);
      }
    } finally {
      await pdf.close();
    }
  }, 60_000);
});
