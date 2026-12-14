import { sirenText, vatText, withCentsMark } from '@legarec/contracts';
import { BILLING_SAMPLE_LINES, sourceOf, TEMPLATE_CATALOGUE, TEMPLATE_SAMPLES, type StoredTemplate } from '@legarec/contracts/templateCatalogue';
import type { BillingFacts } from '../templates/engine';
import type { BillingPrint, billingView } from './billing-pdf.jobs';
import type { CommercialPrint, commercialView } from './commercial-pdf';

/** The version of a template an issued document kept (`app.billing_print`, `app.commercial_print`). */
export interface PinnedTemplate {
  code: string;
  source: string;
}

/**
 * The source a document prints with: the version it kept at its issuance, else the catalogue's (a document issued before
 * 14/12/2026, or while the catalogue was in service): a new publication never changes a PDF downloaded again.
 */
export function printedSource(pinned: PinnedTemplate | null, catalogue: string): string {
  if (pinned) return pinned.source;
  return sourceOf(TEMPLATE_CATALOGUE.find((item) => item.id === catalogue)!);
}

/** The rate the lines were taxed at, as they add up (« 20 % »): never a rate typed here. */
export const vatRate = (net: number, vat: number) => (net > 0 ? `${(Math.round((vat * 1000) / net) / 10).toLocaleString('fr-FR')} %` : '');

type InvoiceView = ReturnType<typeof billingView>;
type OfferView = ReturnType<typeof commercialView>;

/**
 * The fields of Facturation (`mergeFields.ts`, in French) for what an invoice, a credit note, a quote or a contract prints
 * (in English): the values already written (`13 547.25 €`, `05/12/2026`), the lines as the list `lignes`; and what the fixed
 * blocks read besides (`bloc`): the kind of document, the address in lines, the notes, the conditions, the identity.
 */
export function billingFields(view: InvoiceView | OfferView): Omit<BillingFacts, 'source'> {
  const offer = 'quote' in view;
  const contract = offer && !view.quote;
  const credit = !offer && view.credit;
  const totals = view.totals;
  // The firm kept at the issuance, completed by that of the day: every value as typed in Paramètres › Cabinet.
  const firm: Record<string, string | undefined> = view.firm;
  const data = {
    cabinet: {
      nom: firm.name ?? '',
      adresse: firm.address ?? '',
      telephone: firm.phone ?? '',
      email: firm.email ?? '',
      siren: sirenText(firm.siren),
      tva: vatText(firm.vat),
    },
    document: {
      numero: view.document.number,
      date: view.document.issuedOn,
      // The due day of an invoice typed by hand, the end of the validity of a quote.
      echeance: offer ? view.document.validUntil : view.dueOn,
      periode: !offer && view.coversUntil ? `jusqu’au ${view.coversUntil}` : '',
      objet: offer ? view.topic : '',
      facture_corrigee: !offer && view.corrected ? `${view.corrected.number} du ${view.corrected.issuedOn}` : '',
      total_ht: totals?.net ?? '',
      taux_tva: totals?.vatRate ?? '',
      tva: totals?.vat ?? '',
      total_ttc: totals?.gross ?? '',
    },
    client: {
      nom: view.client.legalName,
      adresse: view.client.address.join(', '),
      siren: sirenText(view.client.siren),
      tva: vatText(view.client.vatNumber),
      contact: offer ? view.client.signer : '',
    },
    commission: { taux: offer ? view.terms.rate : '' },
    contrat: {
      frais_ouverture: offer ? view.terms.fee : '',
      echeancier: offer ? view.terms.plan : '',
      date_effet: offer ? view.terms.start : '',
      duree: offer ? view.terms.term : '',
      preavis: offer ? view.terms.notice : '',
    },
    lignes: view.lines.map((line) => ({ designation: line.label, detail: line.detail, montant_ht: line.net, tva: line.vat, montant_ttc: line.gross })),
  };
  return {
    data,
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
      notes: offer ? [] : view.notes,
      conditions: offer ? view.conditions : view.terms,
      decisions: offer ? view.notes : [],
      identite: view.identity,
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
export function samplePrint(item: Pick<StoredTemplate, 'id' | 'kind' | 'quote'>, index: number): { print: BillingPrint } | { offer: CommercialPrint } {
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
        id: 'apercu',
        kind: item.quote ? 'QUOTE' : 'CONTRACT',
        templateId: item.quote ? 'amiable' : 'convention',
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
      id: 'apercu',
      kind: 'INVOICE',
      number: values['document.numero'] ?? '',
      issuedOn,
      dueOn: commission ? null : isoDay(values['document.echeance']),
      net,
      vat,
      gross: net + vat,
      reason: null,
      followUp: null,
      snapshot: null,
      client,
      corrected: null,
      settledOn: null,
      settledBy: null,
      coversUntil: commission ? isoDay(values['document.periode']) : null,
      lines,
      template: null,
    },
  };
}
