import { formatCents, isOwnTemplate, sirenText, vatText, withCentsMark } from '@legarec/contracts';
import type { Zones } from '@legarec/contracts';
import {
  BILLING_SAMPLE_LINES,
  catalogueZones,
  TEMPLATE_CATALOGUE,
  TEMPLATE_SAMPLES,
  zonesOfStored,
  type StoredTemplate,
} from '@legarec/contracts/templateCatalogue';
import type { BillingBlocks, BillingFamily, BillingLine } from '@legarec/documents';
import type { BillingPrint, billingView } from './billing-pdf.jobs';
import type { CommercialPrint, commercialView } from './commercial-pdf';

/**
 * The version of a template an issued document kept (`app.billing_print`, `app.commercial_print`): its code, its source,
 * and how it is written: `text`, the zones of the firm (15/12/2026); `hbs`, a page of Handlebars of before, which the
 * document never prints again but from the PDF frozen once (`frozen_billing_pdfs`, question 458).
 */
export interface PinnedTemplate {
  code: string;
  source: string;
  format: 'hbs' | 'text';
}

/** The page of Facturation a document prints in: its own kind, whatever its template. */
export const familyOf = (read: { print: unknown } | { offer: Pick<CommercialPrint, 'kind'> }): BillingFamily => ('offer' in read ? read.offer.kind : 'INVOICE');

/**
 * The zones a document prints with: the version it kept at its issuance, else the catalogue's (a document issued while the
 * catalogue was in service): a new publication never changes a PDF downloaded again.
 */
export function printedZones(pinned: PinnedTemplate | null, catalogue: string): { code: string; zones: Zones } {
  const kept = pinned?.format === 'text' ? zonesOfStored(pinned.source) : null;
  if (pinned && kept) return { code: pinned.code, zones: kept };
  return { code: catalogue, zones: catalogueZones(TEMPLATE_CATALOGUE.find((item) => item.id === catalogue)!) };
}

/** A line as PostgreSQL reads it for a PDF, in cents; `quantity` and `unit` for a document issued since 26/12/2026 only. */
export interface PrintedLine {
  label: string;
  /** The precision of a line, given by the example of a preview only. */
  detail?: string;
  net: number;
  vat: number;
  gross: number;
  quantity?: number;
  unit?: number;
}
/** Its values as written: the quantity and the unit price together, or neither (a document of before reprints unchanged). */
export function lineView(line: PrintedLine) {
  const money = (cents: number) => formatCents(cents, { decimals: 'always' });
  return {
    label: line.label,
    detail: line.detail ?? '',
    net: money(line.net),
    vat: money(line.vat),
    gross: money(line.gross),
    ...(line.quantity === undefined || line.unit === undefined
      ? {}
      : { quantity: line.quantity.toLocaleString('fr-FR', { maximumFractionDigits: 3 }), unit: money(line.unit) }),
  };
}

/** An invoice, a credit note, a quote or a contract issued from this day follows the models of 29/12/2026; one issued before reprints as it left. */
const MODELS_SINCE = '2026-12-31';
/** The example of Paramètres › Modèles, dated in the past: always the layout of the day. A document being typed has its own day. */
export const SAMPLE_ID = 'exemple';
export const onModels = (print: { id: string; issuedOn: string }) => print.id === SAMPLE_ID || print.issuedOn >= MODELS_SINCE;

/** The rate the lines were taxed at, as they add up (« 20 % »): never a rate typed here. */
export const vatRate = (net: number, vat: number) => (net > 0 ? `${(Math.round((vat * 1000) / net) / 10).toLocaleString('fr-FR')} %` : '');

type InvoiceView = ReturnType<typeof billingView>;
type OfferView = ReturnType<typeof commercialView>;

/** What an invoice, a credit note, a quote or a contract prints: its fields, its lines, and what the fixed parts read. */
export interface BillingFields {
  values: Record<string, string>;
  lines: BillingLine[];
  bloc: BillingBlocks;
}

/**
 * The fields of Facturation (`mergeFields.ts`, in French) for what an invoice, a credit note, a quote or a contract prints
 * (in English): the values already written (`13 547.25 €`, `05/12/2026`), the lines; and what the fixed parts read besides
 * (`bloc`): the kind of document, the address in lines, the notes, the conditions, the identity.
 */
export function billingFields(view: InvoiceView | OfferView): BillingFields {
  const offer = 'quote' in view;
  const contract = offer && !view.quote;
  const credit = !offer && view.credit;
  const totals = view.totals;
  // The firm kept at the issuance, completed by that of the day: every value as typed in Paramètres › Cabinet.
  const firm: Record<string, string | undefined> = view.firm;
  return {
    values: {
      'cabinet.nom': firm.name ?? '',
      'cabinet.adresse': firm.address ?? '',
      'cabinet.telephone': firm.phone ?? '',
      'cabinet.email': firm.email ?? '',
      'cabinet.siren': sirenText(firm.siren),
      'cabinet.tva': vatText(firm.vat),
      'document.numero': view.document.number,
      'document.date': view.document.issuedOn,
      // The due day of an invoice typed by hand, the end of the validity of a quote.
      'document.echeance': offer ? view.document.validUntil : view.dueOn,
      'document.periode': !offer && view.coversUntil ? `jusqu’au ${view.coversUntil}` : '',
      'document.objet': offer ? view.topic : '',
      'document.facture_corrigee': !offer && view.corrected ? `${view.corrected.number} du ${view.corrected.issuedOn}` : '',
      'document.total_ht': totals?.net ?? '',
      'document.taux_tva': totals?.vatRate ?? '',
      'document.tva': totals?.vat ?? '',
      'document.total_ttc': totals?.gross ?? '',
      'client.nom': view.client.legalName,
      'client.adresse': view.client.address.join(', '),
      'client.siren': sirenText(view.client.siren),
      'client.tva': vatText(view.client.vatNumber),
      'client.contact': offer ? view.client.signer : '',
      'commission.taux': offer ? view.terms.rate : '',
      'contrat.frais_ouverture': offer ? view.terms.fee : '',
      'contrat.echeancier': offer ? view.terms.plan : '',
      'contrat.date_effet': offer ? view.terms.start : '',
      'contrat.duree': offer ? view.terms.term : '',
      'contrat.preavis': offer ? view.terms.notice : '',
    },
    lines: view.lines.map((line) => ({
      designation: line.label,
      detail: line.detail,
      montant_ht: line.net,
      tva: line.vat,
      montant_ttc: line.gross,
      ...(line.quantity !== undefined && line.unit !== undefined ? { quantite: line.quantity, prix_unitaire: line.unit } : {}),
    })),
    bloc: {
      titre: view.document.title,
      numero: view.document.number,
      libelle_numero: offer ? (contract ? 'N° de contrat' : 'N° de devis') : credit ? 'N° d’avoir' : 'N° de facture',
      emetteur: contract ? 'Cabinet' : 'Émetteur',
      destinataire: contract ? 'Créancier' : 'Client',
      adresse: view.client.address,
      facture: !offer && !credit,
      avoir: credit,
      devis: offer && !contract,
      ...(!offer && view.detailed ? { avoir_detaille: true, motif: view.motive, suite: view.settlement } : {}),
      notes: offer ? [] : view.notes,
      conditions: offer ? view.conditions : view.terms,
      decisions: offer ? view.notes : [],
      identite: view.identity,
      ...(view.onModels ? { modele: { forme: firm.legalForm ?? '', rcs: firm.rcs ?? '' } } : {}),
    },
  };
}

/** `23/11/2026` as the database gives a day: `2026-11-23`. */
const isoDay = (text: string | undefined) =>
  (text ?? '')
    .match(/\d{2}\/\d{2}\/\d{4}/u)?.[0]
    ?.split('/')
    .reverse()
    .join('-') ?? '';

/**
 * An example of the preview (« Dossier utilisé pour l’aperçu ») as an issued document of this template: a commission
 * covers a period, an invoice typed by hand has its due day, a quote its lines, a contract its terms. Printed by the same
 * path as a real one, so that the preview shows what leaves; nothing of a real client.
 */
export function samplePrint(
  item: Pick<StoredTemplate, 'id' | 'name' | 'kind' | 'quote' | 'credit'>,
  index: number,
): { print: BillingPrint } | { offer: CommercialPrint } {
  // The amounts of the example written as the firm writes them (« Séparateur des centimes », 14/12/2026).
  const values: Record<string, string> = Object.fromEntries(
    Object.entries(TEMPLATE_SAMPLES[index]?.values ?? {}).map(([code, value]) => [code, withCentsMark(value)]),
  );
  const [street = '', town = ''] = (values['client.adresse'] ?? '').split(/\n|,\s*(?=\d{5}\s)/u);
  const [, postalCode = null, city = null] = /^(\d{5})\s+(.+)$/u.exec(town.trim()) ?? [];
  const client = {
    name: values['client.nom'] ?? '',
    legalName: values['client.nom'] ?? '',
    address: street.trim() || null,
    postalCode,
    city,
    siren: (values['client.siren'] ?? '').replace(/\s/gu, '') || null,
    vatNumber: (values['client.tva'] ?? '').replace(/\s/gu, '') || null,
  };
  const issuedOn = isoDay(values['document.date']);
  const offer = item.kind === 'CONTRACT' || item.quote;
  const lines = (offer ? (item.quote ? BILLING_SAMPLE_LINES.quote : []) : BILLING_SAMPLE_LINES.invoice).map((line) => ({
    ...line,
    detail: withCentsMark(line.detail),
    gross: line.net + line.vat,
  }));
  const net = lines.reduce((sum, line) => sum + line.net, 0);
  const vat = lines.reduce((sum, line) => sum + line.vat, 0);
  if (offer) {
    const term = (id: string, code: string) => ({ id, label: id, value: values[code] ?? '' });
    return {
      offer: {
        id: SAMPLE_ID,
        kind: item.quote ? 'QUOTE' : 'CONTRACT',
        templateId: item.quote ? 'amiable' : 'convention',
        topic: isOwnTemplate(item.id) ? item.name : null,
        number: item.quote ? 'DE-2026-0043' : 'CT-2026-0007',
        issuedOn,
        validUntil: item.quote ? isoDay(values['document.echeance']) : null,
        net: item.quote ? net : null,
        vat: item.quote ? vat : null,
        gross: item.quote ? net + vat : null,
        snapshot: { firm: {}, client: { ...client, signer: values['client.contact'] ?? null } },
        terms: item.quote
          ? []
          : [
              term('rate', 'commission.taux'),
              term('fee', 'contrat.frais_ouverture'),
              term('plan', 'contrat.echeancier'),
              term('start', 'contrat.date_effet'),
              term('term', 'contrat.duree'),
              term('notice', 'contrat.preavis'),
            ],
        decision: null,
        decidedOn: null,
        creditorId: null,
        lines,
        template: null,
      },
    };
  }
  const commission = item.id === 'fac-com';
  return {
    print: {
      id: SAMPLE_ID,
      kind: item.credit ? 'CREDIT_NOTE' : 'INVOICE',
      number: item.credit ? 'AV-2026-0012' : (values['document.numero'] ?? ''),
      issuedOn,
      dueOn: commission || item.credit ? null : isoDay(values['document.echeance']),
      net,
      vat,
      gross: net + vat,
      reason: item.credit ? 'Frais facturés deux fois' : null,
      followUp: item.credit ? 'DEDUCTED' : null,
      snapshot: null,
      client,
      corrected: item.credit ? { number: values['document.numero'] ?? '', issuedOn } : null,
      settledOn: null,
      settledBy: null,
      coversUntil: commission ? isoDay(values['document.periode']) : null,
      lines,
      template: null,
    },
  };
}
