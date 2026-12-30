import { COMMERCIAL_SUBJECTS, formatCents, formatSiren } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { lineView, onModels, vatRate, type PinnedTemplate, type PrintedLine } from './billing-fields';

/** What `app.commercial_print` reads of an issued quote or contract (question 300): amounts in cents, days as `2026-12-05`. */
export interface CommercialPrint {
  id: string;
  kind: 'QUOTE' | 'CONTRACT';
  templateId: string;
  /** The name of the template of the firm it was written from (24/12/2026); null for one of the catalogue. */
  topic: string | null;
  number: string;
  issuedOn: string;
  validUntil: string | null;
  net: number | null;
  vat: number | null;
  gross: number | null;
  snapshot: {
    firm: Record<string, string>;
    client: {
      name: string;
      legalName: string;
      address: string | null;
      postalCode?: string | null;
      city?: string | null;
      siren: string | null;
      vatNumber?: string | null;
      signer: string | null;
      prospect?: boolean;
    };
  };
  terms: { id: string; label: string; value: string }[];
  decision: 'ACCEPTED' | 'REFUSED' | 'SIGNED' | null;
  decidedOn: string | null;
  creditorId: string | null;
  lines: PrintedLine[];
  /** The version of its template kept at its issuance (13/12/2026); null: the catalogue's. */
  template: PinnedTemplate | null;
}

/** An issued quote or contract, for whoever reads the billing; null for anything else (an invoice, a credit note, nothing). */
export const readCommercialPrint = async (tx: Transaction, id: string): Promise<CommercialPrint | null> => {
  const [row] = await tx.$queryRaw<{ data: CommercialPrint | null }[]>`SELECT app.commercial_print(${id}::uuid) AS data`;
  return row?.data ?? null;
};

/** The name of its file: its number only, never anyone's name. */
export const commercialFileName = (print: Pick<CommercialPrint, 'kind' | 'number'>) => `${print.kind === 'QUOTE' ? 'devis' : 'contrat'}-${print.number}.pdf`;

const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });

/**
 * What a quote or a contract prints, before `billingFields` names it as the templates do: the firm and the client as they
 * were at the issuance, the form and the RCS of the firm as they are (`current`). No electronic signature (question 299):
 * the client dates and signs the paper.
 */
export function commercialView(print: CommercialPrint, current: Record<string, string>) {
  const quote = print.kind === 'QUOTE';
  // Its e-mail is the one kept at the issuance (since 26/12/2026): a document of before had none. An example keeps no firm.
  const kept = print.snapshot.firm;
  const firm: Record<string, string> = { ...current, email: Object.keys(kept).length > 0 ? '' : (current.email ?? ''), ...kept };
  const client = print.snapshot.client;
  const term = (id: string) => print.terms.find((item) => item.id === id)?.value ?? '';
  const identity = `${firm.name}, ${current.legalForm}. ${firm.rcs}`;
  const notes: string[] = [];
  if (print.decision === 'ACCEPTED' && print.decidedOn) notes.push(`Devis accepté le ${day(print.decidedOn)}.`);
  if (print.decision === 'REFUSED' && print.decidedOn) notes.push(`Devis refusé le ${day(print.decidedOn)}.`);
  if (print.decision === 'SIGNED' && print.decidedOn) notes.push(`Contrat signé le ${day(print.decidedOn)}.`);
  return {
    quote,
    firm: { ...firm, siren: formatSiren(firm.siren ?? '') },
    document: {
      title: quote ? 'Devis' : 'Contrat',
      number: print.number,
      issuedOn: day(print.issuedOn),
      validUntil: print.validUntil ? day(print.validUntil) : '',
    },
    client: {
      legalName: client.legalName || client.name,
      address: [client.address, [client.postalCode, client.city].filter(Boolean).join(' ')].filter((line): line is string => Boolean(line)),
      siren: client.siren ? formatSiren(client.siren) : '',
      vatNumber: client.vatNumber ?? '',
      signer: client.signer ?? '',
    },
    // What it is about, by its template: « Recouvrement amiable », « Convention de recouvrement amiable ».
    topic: print.topic ?? COMMERCIAL_SUBJECTS[print.templateId] ?? '',
    lines: print.lines.map(lineView),
    totals: quote
      ? { net: money(print.net ?? 0), vat: money(print.vat ?? 0), vatRate: vatRate(print.net ?? 0, print.vat ?? 0), gross: money(print.gross ?? 0) }
      : null,
    // The terms of a contract as typed: rate, fee, plan, start, term and notice.
    terms: Object.fromEntries(['rate', 'fee', 'plan', 'start', 'term', 'notice'].map((id) => [id, term(id)])) as Record<
      'rate' | 'fee' | 'plan' | 'start' | 'term' | 'notice',
      string
    >,
    notes,
    onModels: onModels(print),
    // The conditions of a quote; a contract has its own in its template.
    conditions: quote
      ? `Devis valable 30 jours, jusqu’au ${print.validUntil ? day(print.validUntil) : ''}. Bon pour accord : retour du devis daté et signé. Les frais de procédure réels sont refacturés sur justificatif.`
      : '',
    identity,
  };
}
