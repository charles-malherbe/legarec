import { AFRelationship, PDFArray, PDFDocument, PDFHexString, PDFName, PDFNumber, PDFRawStream, PDFString } from 'pdf-lib';
import { createHash } from 'node:crypto';
import type { BillingPrint, Firm } from './billing-pdf.jobs';

/**
 * Factur-X (30/12/2026, question 78): an invoice or a credit note carries its own data, in the European format (EN 16931,
 * syntax CII), inside its PDF (PDF/A-3). What a person reads and what a software reads are one file.
 */

/** Issued from this day; one issued before reprints as it left. */
export const FACTUR_X_SINCE = '2026-12-31';
const PROFILE = 'urn:cen.eu:en16931:2017';
const FILE = 'factur-x.xml';
/** sRGB, « Compact ICC Profiles » (saucecontrol, CC0): PDF/A asks for the colours of the page to be named. */
const SRGB =
  'AAAByGxjbXMCEAAAbW50clJHQiBYWVogB+IAAwAUAAkADgAdYWNzcE1TRlQAAAAAc2F3c2N0cmwAAAAAAAAAAAAAAAAAAPbWAAEAAAAA0y1oYW5knZEAPUCAsD1AdCyBnqUijgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAJZGVzYwAAAPAAAABfY3BydAAAAQwAAAAMd3RwdAAAARgAAAAUclhZWgAAASwAAAAUZ1hZWgAAAUAAAAAUYlhZWgAAAVQAAAAUclRSQwAAAWgAAABgZ1RSQwAAAWgAAABgYlRSQwAAAWgAAABgZGVzYwAAAAAAAAAFdVJHQgAAAAAAAAAAAAAAAHRleHQAAAAAQ0MwAFhZWiAAAAAAAADzVAABAAAAARbJWFlaIAAAAAAAAG+gAAA48gAAA49YWVogAAAAAAAAYpYAALeJAAAY2lhZWiAAAAAAAAAkoAAAD4UAALbEY3VydgAAAAAAAAAqAAAAfAD4AZwCdQODBMkGTggSChgMYg70Ec8U9hhqHC4gQySsKWoufjPrObM/1kZXTTZUdlwXZB1shnVWfo2ILJI2nKunjLLbvpnKx9dl5Hfx+f//';

const escape = (text: string) =>
  text
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .trim();
/** An element, or nothing when its text is empty: an empty element is refused. */
const el = (name: string, text: string | null | undefined, attributes = '') => {
  const value = escape(text ?? '');
  return value ? `<${name}${attributes}>${value}</${name}>` : '';
};
const euros = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
const day = (name: string, iso: string, prefix = 'udt') =>
  `<${name}><${prefix}:DateTimeString format="102">${iso.slice(0, 10).replaceAll('-', '')}</${prefix}:DateTimeString></${name}>`;
const digits = (text: string | null | undefined) => (text ?? '').replace(/[^0-9A-Za-z]/gu, '').toUpperCase();

/** The rates of VAT in France, in hundredths of a percent. */
const RATES = [2000, 1000, 550, 210];
/** The rate a line was taxed at, to the cent; null when it is none of them: its data would then contradict the page. */
const rateOf = (net: number, vat: number) => RATES.find((rate) => Math.abs((net * rate) / 10_000 - vat) <= 1) ?? null;
const percent = (rate: number) => (rate / 100).toFixed(2);

interface Address {
  street: string;
  postalCode: string;
  city: string;
}
/** « 12 rue Haute, 69003 Lyon » in its three parts; whole in the first when no postal code is read. */
function addressOf(text: string): Address {
  const [, street = '', postalCode = '', city = ''] = /^([\s\S]*?)[\s,]*\b(\d{5})\s+([^,\n]+)/u.exec(text.trim()) ?? [];
  return city ? { street, postalCode, city } : { street: text, postalCode: '', city: '' };
}
const party = (tag: string, name: string, siren: string, vat: string, address: Address) =>
  `<ram:${tag}>` +
  el('ram:Name', name) +
  (/^\d{9}$/u.test(siren) ? `<ram:SpecifiedLegalOrganization><ram:ID schemeID="0002">${siren}</ram:ID></ram:SpecifiedLegalOrganization>` : '') +
  '<ram:PostalTradeAddress>' +
  el('ram:PostcodeCode', address.postalCode) +
  el('ram:LineOne', address.street.replace(/\s+/gu, ' ')) +
  el('ram:CityName', address.city) +
  '<ram:CountryID>FR</ram:CountryID></ram:PostalTradeAddress>' +
  (/^[A-Z]{2}[0-9A-Z]{2,13}$/u.test(vat) ? `<ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">${vat}</ram:ID></ram:SpecifiedTaxRegistration>` : '') +
  `</ram:${tag}>`;

/**
 * The data of an invoice or a credit note, or null when the document cannot say them: a line without VAT (its reason is
 * not known here), lines that do not add up, a firm without its number of VAT. The PDF then leaves as it is.
 * `firm` and `terms` (for a credit note, how it is settled): those the page prints (`billingView`).
 */
export function facturXml(print: BillingPrint, firm: Firm, terms: string): string | null {
  const credit = print.kind === 'CREDIT_NOTE';
  const client = print.snapshot?.client ?? print.client;
  const seller = { siren: digits(firm.siren), vat: digits(firm.vat) };
  if (!/^\d{9}$/u.test(seller.siren) || !/^FR[0-9A-Z]{2}\d{9}$/u.test(seller.vat)) return null;
  const lines = print.lines.map((line) => ({ ...line, rate: rateOf(line.net, line.vat) }));
  const sum = (amounts: number[]) => amounts.reduce((total, amount) => total + amount, 0);
  if (!lines.length || lines.some((line) => line.net <= 0 || line.rate === null)) return null;
  if (sum(lines.map((line) => line.net)) !== print.net || sum(lines.map((line) => line.vat)) !== print.vat || print.net + print.vat !== print.gross)
    return null;
  const professional = Boolean(client.siren?.trim());
  const note = (code: string, text: string) => `<ram:IncludedNote>${el('ram:Content', text)}<ram:SubjectCode>${code}</ram:SubjectCode></ram:IncludedNote>`;
  const notes = credit
    ? print.reason
      ? note('AAI', `Motif de l’avoir : ${print.reason}`)
      : ''
    : (professional ? note('PMT', 'Indemnité forfaitaire pour frais de recouvrement : 40 € (article L441-10 du Code de commerce).') : '') +
      note('PMD', `Pénalités de retard : ${firm.lateRate}.`) +
      note('AAB', 'Escompte pour paiement anticipé : néant.');
  const items = lines.map((line, index) => {
    // The quantity and its unit price only when they give the amount of the line, to the cent.
    const counted = line.quantity !== undefined && line.unit !== undefined && line.quantity > 0 && Math.round(line.quantity * line.unit) === line.net;
    const [quantity, unit] = counted ? [line.quantity!, line.unit!] : [1, line.net];
    return (
      '<ram:IncludedSupplyChainTradeLineItem>' +
      `<ram:AssociatedDocumentLineDocument><ram:LineID>${index + 1}</ram:LineID></ram:AssociatedDocumentLineDocument>` +
      `<ram:SpecifiedTradeProduct>${el('ram:Name', line.label) || '<ram:Name>Prestation</ram:Name>'}${el('ram:Description', line.detail)}</ram:SpecifiedTradeProduct>` +
      `<ram:SpecifiedLineTradeAgreement><ram:NetPriceProductTradePrice><ram:ChargeAmount>${euros(unit)}</ram:ChargeAmount></ram:NetPriceProductTradePrice></ram:SpecifiedLineTradeAgreement>` +
      `<ram:SpecifiedLineTradeDelivery><ram:BilledQuantity unitCode="C62">${quantity}</ram:BilledQuantity></ram:SpecifiedLineTradeDelivery>` +
      `<ram:SpecifiedLineTradeSettlement><ram:ApplicableTradeTax><ram:TypeCode>VAT</ram:TypeCode><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${percent(line.rate!)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>` +
      `<ram:SpecifiedTradeSettlementLineMonetarySummation><ram:LineTotalAmount>${euros(line.net)}</ram:LineTotalAmount></ram:SpecifiedTradeSettlementLineMonetarySummation></ram:SpecifiedLineTradeSettlement>` +
      '</ram:IncludedSupplyChainTradeLineItem>'
    );
  });
  const taxes = RATES.map((rate) => ({ rate, of: lines.filter((line) => line.rate === rate) }))
    .filter(({ of }) => of.length)
    .map(
      ({ rate, of }) =>
        `<ram:ApplicableTradeTax><ram:CalculatedAmount>${euros(sum(of.map((line) => line.vat)))}</ram:CalculatedAmount><ram:TypeCode>VAT</ram:TypeCode><ram:BasisAmount>${euros(sum(of.map((line) => line.net)))}</ram:BasisAmount><ram:CategoryCode>S</ram:CategoryCode><ram:RateApplicablePercent>${percent(rate)}</ram:RateApplicablePercent></ram:ApplicableTradeTax>`,
    );
  const buyer: Address = { street: client.address ?? '', postalCode: client.postalCode ?? '', city: client.city ?? '' };
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<rsm:CrossIndustryInvoice xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100">' +
    `<rsm:ExchangedDocumentContext><ram:GuidelineSpecifiedDocumentContextParameter><ram:ID>${PROFILE}</ram:ID></ram:GuidelineSpecifiedDocumentContextParameter></rsm:ExchangedDocumentContext>` +
    `<rsm:ExchangedDocument>${el('ram:ID', print.number)}<ram:TypeCode>${credit ? 381 : 380}</ram:TypeCode>${day('ram:IssueDateTime', print.issuedOn)}${notes}</rsm:ExchangedDocument>` +
    '<rsm:SupplyChainTradeTransaction>' +
    items.join('') +
    '<ram:ApplicableHeaderTradeAgreement>' +
    party('SellerTradeParty', firm.name, seller.siren, seller.vat, addressOf(firm.address)) +
    party('BuyerTradeParty', client.legalName || client.name, digits(client.siren), digits(client.vatNumber), buyer) +
    '</ram:ApplicableHeaderTradeAgreement><ram:ApplicableHeaderTradeDelivery/>' +
    '<ram:ApplicableHeaderTradeSettlement><ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode>' +
    taxes.join('') +
    (terms || print.dueOn
      ? `<ram:SpecifiedTradePaymentTerms>${el('ram:Description', terms)}${print.dueOn ? day('ram:DueDateDateTime', print.dueOn) : ''}</ram:SpecifiedTradePaymentTerms>`
      : '') +
    `<ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${euros(print.net)}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${euros(print.net)}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount currencyID="EUR">${euros(print.vat)}</ram:TaxTotalAmount><ram:GrandTotalAmount>${euros(print.gross)}</ram:GrandTotalAmount><ram:DuePayableAmount>${euros(print.gross)}</ram:DuePayableAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>` +
    (credit && print.corrected
      ? `<ram:InvoiceReferencedDocument>${el('ram:IssuerAssignedID', print.corrected.number)}${day('ram:FormattedIssueDateTime', print.corrected.issuedOn, 'qdt')}</ram:InvoiceReferencedDocument>`
      : '') +
    '</ram:ApplicableHeaderTradeSettlement></rsm:SupplyChainTradeTransaction></rsm:CrossIndustryInvoice>'
  );
}

const xmp = (title: string, author: string, at: string) => `<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
<rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/"><pdfaid:part>3</pdfaid:part><pdfaid:conformance>B</pdfaid:conformance></rdf:Description>
<rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${escape(title)}</rdf:li></rdf:Alt></dc:title><dc:creator><rdf:Seq><rdf:li>${escape(author)}</rdf:li></rdf:Seq></dc:creator></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/"><pdf:Producer>Legarec</pdf:Producer></rdf:Description>
<rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/"><xmp:CreatorTool>Legarec</xmp:CreatorTool><xmp:CreateDate>${at}</xmp:CreateDate><xmp:ModifyDate>${at}</xmp:ModifyDate></rdf:Description>
<rdf:Description rdf:about="" xmlns:pdfaExtension="http://www.aiim.org/pdfa/ns/extension/" xmlns:pdfaSchema="http://www.aiim.org/pdfa/ns/schema#" xmlns:pdfaProperty="http://www.aiim.org/pdfa/ns/property#"><pdfaExtension:schemas><rdf:Bag><rdf:li rdf:parseType="Resource"><pdfaSchema:schema>Factur-X PDFA Extension Schema</pdfaSchema:schema><pdfaSchema:namespaceURI>urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#</pdfaSchema:namespaceURI><pdfaSchema:prefix>fx</pdfaSchema:prefix><pdfaSchema:property><rdf:Seq>${[
  ['DocumentFileName', 'The name of the embedded XML document'],
  ['DocumentType', 'The type of the hybrid document in capital letters, e.g. INVOICE or ORDER'],
  ['Version', 'The actual version of the standard applying to the embedded XML document'],
  ['ConformanceLevel', 'The conformance level of the embedded XML document'],
]
  .map(
    ([name, text]) =>
      `<rdf:li rdf:parseType="Resource"><pdfaProperty:name>${name}</pdfaProperty:name><pdfaProperty:valueType>Text</pdfaProperty:valueType><pdfaProperty:category>external</pdfaProperty:category><pdfaProperty:description>${text}</pdfaProperty:description></rdf:li>`,
  )
  .join('')}</rdf:Seq></pdfaSchema:property></rdf:li></rdf:Bag></pdfaExtension:schemas></rdf:Description>
<rdf:Description rdf:about="" xmlns:fx="urn:factur-x:pdfa:CrossIndustryDocument:invoice:1p0#"><fx:DocumentType>INVOICE</fx:DocumentType><fx:DocumentFileName>${FILE}</fx:DocumentFileName><fx:Version>1.0</fx:Version><fx:ConformanceLevel>EN 16931</fx:ConformanceLevel></rdf:Description>
</rdf:RDF></x:xmpmeta>
<?xpacket end="w"?>`;

/** The page Chromium wrote, with the data of the document inside: PDF/A-3, dated from the day of its issuance. */
export async function withFacturX(page: Uint8Array, xml: string, print: Pick<BillingPrint, 'kind' | 'number' | 'issuedOn'>, author: string): Promise<Buffer> {
  const pdf = await PDFDocument.load(page, { updateMetadata: false });
  const { context, catalog } = pdf;
  const title = `${print.kind === 'CREDIT_NOTE' ? 'Avoir' : 'Facture'} ${print.number}`;
  const at = new Date(`${print.issuedOn.slice(0, 10)}T12:00:00Z`);
  await pdf.attach(new TextEncoder().encode(xml), FILE, {
    mimeType: 'text/xml',
    description: 'Factur-X',
    creationDate: at,
    modificationDate: at,
    afRelationship: AFRelationship.Alternative,
  });
  pdf.setTitle(title);
  pdf.setAuthor(author);
  pdf.setCreator('Legarec');
  pdf.setProducer('Legarec');
  pdf.setCreationDate(at);
  pdf.setModificationDate(at);
  const stream = (bytes: Uint8Array, entries: Record<string, PDFName | PDFNumber>) =>
    context.register(PDFRawStream.of(context.obj({ ...entries, Length: bytes.length }), bytes));
  catalog.set(
    PDFName.of('Metadata'),
    stream(new TextEncoder().encode(xmp(title, author, at.toISOString().replace('.000Z', 'Z'))), { Type: PDFName.of('Metadata'), Subtype: PDFName.of('XML') }),
  );
  const intent = context.obj({
    Type: 'OutputIntent',
    S: 'GTS_PDFA1',
    OutputConditionIdentifier: PDFString.of('sRGB'),
    Info: PDFString.of('sRGB'),
    DestOutputProfile: stream(Buffer.from(SRGB, 'base64'), { N: PDFNumber.of(3) }),
  });
  catalog.set(PDFName.of('OutputIntents'), context.obj([context.register(intent)]));
  const id = PDFHexString.of(createHash('sha256').update(page).update(xml).digest('hex').slice(0, 32));
  const ids = PDFArray.withContext(context);
  ids.push(id);
  ids.push(id);
  context.trailerInfo.ID = ids;
  return Buffer.from(await pdf.save({ useObjectStreams: false, addDefaultPage: false, updateFieldAppearances: false }));
}
