import { formatCents, formatSiren } from '@legarec/contracts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import type { RateLimit } from '../../platform/limits/rate-limits';
import type { Outbox } from '../../platform/queue/outbox';
import { charteAssets, charteEngine } from '../../platform/pdf/charte';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import { SettingValues } from '../settings/values';
import { commercialFileName, commercialView, readCommercialPrint } from './commercial-pdf';

interface Party {
  name: string;
  legalName: string;
  address: string | null;
  postalCode: string | null;
  city: string | null;
  siren: string | null;
  vatNumber: string | null;
}
/** What `app.billing_print` reads: amounts in cents, days as `2026-12-05`. */
export interface BillingPrint {
  id: string;
  kind: 'INVOICE' | 'CREDIT_NOTE';
  number: string;
  issuedOn: string;
  /** An invoice typed by hand (question 298): due 30 days after its issuance; null for a commission. */
  dueOn: string | null;
  net: number;
  vat: number;
  gross: number;
  reason: string | null;
  followUp: 'NEXT_REMITTANCE' | 'TRANSFER' | 'DEDUCTED' | null;
  snapshot: { firm?: Record<string, string>; client?: Party } | null;
  client: Party;
  corrected: { number: string; issuedOn: string } | null;
  settledOn: string | null;
  /** How an invoice typed by hand was settled, noted by hand. */
  settledBy: 'CHEQUE' | 'TRANSFER' | null;
  coversUntil: string | null;
  lines: { label: string; net: number; vat: number; gross: number }[];
}

/** What the firm prints on its invoices, from Paramètres › Cabinet: nothing in the code. */
const FIRM_FIELDS = ['name', 'address', 'phone', 'siren', 'vat', 'rcs', 'legalForm', 'lateRate'] as const;
type Firm = Record<(typeof FIRM_FIELDS)[number], string>;

/** The PDF of an invoice or a credit note, read by whoever may read the billing. */
export const readBillingPrint = async (tx: Transaction, id: string): Promise<BillingPrint> => {
  const [row] = await tx.$queryRaw<{ data: BillingPrint }[]>`SELECT app.billing_print(${id}::uuid) AS data`;
  return row!.data;
};

const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
/** The rate the lines were taxed at, as they add up: never a rate typed here. */
const vatLabel = (net: number, vat: number) => (net > 0 ? `TVA ${(Math.round((vat * 1000) / net) / 10).toLocaleString('fr-FR')} %` : 'TVA');
const FOLLOW_UPS = {
  NEXT_REMITTANCE: () => 'Montant ajouté à votre prochain reversement.',
  TRANSFER: () => 'Montant remboursé par virement.',
  DEDUCTED: (invoice: string) => `Montant déduit de la facture ${invoice}.`,
} as const;

/** The data of the template `billing.hbs`: a credit note prints the firm and the client as they were at its issuance. */
export function billingView(print: BillingPrint, current: Firm) {
  const credit = print.kind === 'CREDIT_NOTE';
  const byHand = !credit && print.dueOn !== null;
  // The firm and the client as they were at the issuance, when kept (question 249): every document since then; an invoice
  // of commission validated before, or while the firm was incomplete, prints those of the day.
  const kept = print.snapshot?.firm ?? {};
  const firm = Object.fromEntries(FIRM_FIELDS.map((field) => [field, kept[field] ?? current[field]])) as Firm;
  const client = print.snapshot?.client ?? print.client;
  const notes: string[] = [];
  if (credit) {
    if (print.reason) notes.push(`Motif : ${print.reason}`);
    if (print.followUp) notes.push(FOLLOW_UPS[print.followUp](print.corrected?.number ?? ''));
  } else if (byHand) {
    notes.push(`Échéance : ${day(print.dueOn!)}.`);
    if (print.settledOn)
      notes.push(
        `Facture réglée le ${day(print.settledOn)}${print.settledBy === 'CHEQUE' ? ' par chèque' : print.settledBy === 'TRANSFER' ? ' par virement' : ''}.`,
      );
  } else if (print.settledOn) notes.push(`Facture réglée le ${day(print.settledOn)} par déduction du reversement.`);
  const identity = `${firm.name}, ${firm.legalForm}. ${firm.rcs}`;
  return {
    credit,
    firm: { ...firm, siren: formatSiren(firm.siren) },
    document: { title: credit ? 'Avoir' : 'Facture', number: print.number, issuedOn: day(print.issuedOn) },
    corrected: print.corrected ? { number: print.corrected.number, issuedOn: day(print.corrected.issuedOn) } : null,
    client: {
      legalName: client.legalName || client.name,
      address: [client.address, [client.postalCode, client.city].filter(Boolean).join(' ')].filter((line): line is string => Boolean(line)),
      siren: client.siren ? formatSiren(client.siren) : '',
      vatNumber: client.vatNumber ?? '',
    },
    subject: !credit && print.coversUntil ? `Commission sur les sommes encaissées pour votre compte jusqu’au ${day(print.coversUntil)}.` : '',
    lines: print.lines.map((line) => ({ label: line.label, net: money(line.net), vat: money(line.vat), gross: money(line.gross) })),
    totals: {
      net: money(print.net),
      vat: money(print.vat),
      vatLabel: vatLabel(print.net, print.vat),
      gross: money(print.gross),
      // « Net à payer TTC » of the cabinet's model of invoice (06/12/2026).
      label: credit ? 'Total de l’avoir TTC' : 'Net à payer TTC',
    },
    notes,
    // The mentions of the screen « Facturation » (maquette), with the values of the firm: the terms of payment of an invoice
    // (none for a credit note), then the identity of the firm.
    terms: credit
      ? ''
      : `${byHand ? 'Paiement à 30 jours, par virement ou par chèque.' : 'Paiement à 30 jours, ou par déduction du reversement.'} Pénalités de retard : ${firm.lateRate}. Indemnité forfaitaire pour frais de recouvrement : 40 € (article L441-10 du Code de commerce). Escompte pour paiement anticipé : néant. Catégorie de l’opération : prestation de services.`,
    identity,
  };
}

/**
 * The templates of Facturation (`billing.hbs`, `commercial.hbs`), laid out as the cabinet's models of invoice, quote and
 * contract (06/12/2026): the charte, its fonts and the logo of the media kit, inside the page.
 */
export function billingTemplates(templates: string) {
  const engine = charteEngine(templates);
  const brand = charteAssets(templates);
  const invoice = engine.compile(readFileSync(join(templates, 'billing.hbs'), 'utf8'), { strict: true });
  const offer = engine.compile(readFileSync(join(templates, 'commercial.hbs'), 'utf8'), { strict: true });
  return {
    invoice: (view: ReturnType<typeof billingView>) => invoice({ ...view, brand }),
    offer: (view: ReturnType<typeof commercialView>) => offer({ ...view, brand }),
  };
}

/** Chromium writes each one: a few dozen an hour for an account, never hundreds. */
export const BILLING_PDFS: RateLimit = { name: 'billing-pdfs', max: 60, seconds: 3_600 };

/**
 * Asks the worker for the PDF of an invoice or a credit note: PostgreSQL checks who reads it (the billing for the team, its
 * own documents for a creditor), then that it exists (404); one's former requests are removed, one at most each.
 */
export async function askBillingPdf(tx: Transaction, outbox: Outbox, id: string, offers = false): Promise<{ id: string }> {
  // The team may ask for a quote or a contract too (question 300); a creditor reads none.
  const offer = offers ? await readCommercialPrint(tx, id) : null;
  const target = offer ? { commercialId: offer.id } : { documentId: (await readBillingPrint(tx, id)).id };
  const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
  await tx.billingPdf.deleteMany({ where: { requestedBy: me!.id } });
  const made = await tx.billingPdf.create({ data: { requestedBy: me!.id, ...target }, select: { id: true } });
  await outbox.add({ queue: 'pdf', name: 'billing-pdf', payload: { request: made.id } });
  return made;
}

/** The PDF once written, its own requests only; 409 while the worker writes it. The document read again: a right withdrawn since reads nothing. */
export async function takeBillingPdf(
  tx: Transaction,
  id: string,
  offers = false,
): Promise<{ bytes: Buffer; name: string; documentId: string; commercial: boolean }> {
  // A creditor reads no quote nor contract, nor the column that would name one.
  const row = await tx.billingPdf.findUnique({
    where: { id },
    select: { documentId: true, status: true, failure: true, pdf: true, ...(offers ? { commercialId: true } : {}) },
  });
  if (!row) throw notFound();
  if (row.status === 'PENDING') throw conflict('NOT_READY');
  if (row.status === 'FAILED' || !row.pdf) throw conflict(row.failure ?? 'NOT_AVAILABLE');
  if (row.commercialId) {
    const offer = await readCommercialPrint(tx, row.commercialId);
    if (!offer) throw notFound();
    return { bytes: Buffer.from(row.pdf), name: commercialFileName(offer), documentId: offer.id, commercial: true };
  }
  const print = await readBillingPrint(tx, row.documentId!);
  return { bytes: Buffer.from(row.pdf), name: billingFileName(print), documentId: print.id, commercial: false };
}

/** The name of its file: its number only, never anyone's name. */
export const billingFileName = (print: Pick<BillingPrint, 'kind' | 'number'>) => `${print.kind === 'CREDIT_NOTE' ? 'avoir' : 'facture'}-${print.number}.pdf`;

/**
 * The PDF of an invoice or a credit note joined to a message (lot S, V3): read with the rights of the author of the
 * message, written as it leaves; a value of the firm empty or between brackets: `FIRM_INCOMPLETE`, and it does not leave.
 */
export function billingPdfWriter(pdf: Pick<PdfRenderer, 'render'>, templates: string) {
  const render = billingTemplates(templates);
  return async (asAuthor: Run, id: string): Promise<{ bytes: Buffer; name: string } | 'FIRM_INCOMPLETE'> => {
    const facts = await asAuthor(async (tx) => {
      const settings = await SettingValues.read(tx);
      const firm = Object.fromEntries(FIRM_FIELDS.map((field) => [field, settings.text('firm', 'cabinet', field)])) as Firm;
      // A quote or a contract (question 300), or else an invoice or a credit note.
      const offer = await readCommercialPrint(tx, id);
      return { offer, print: offer ? null : await readBillingPrint(tx, id), firm };
    });
    if (FIRM_FIELDS.some((field) => !facts.firm[field].trim())) return 'FIRM_INCOMPLETE';
    try {
      if (facts.offer) return { bytes: await pdf.render(render.offer(commercialView(facts.offer, facts.firm))), name: commercialFileName(facts.offer) };
      return { bytes: await pdf.render(render.invoice(billingView(facts.print!, facts.firm))), name: billingFileName(facts.print!) };
    } catch (error) {
      if (error instanceof FirmIncomplete) return 'FIRM_INCOMPLETE';
      throw error;
    }
  };
}

/**
 * « PDF » of an invoice or a credit note (screen Facturation): written by the worker as the preview of a template is, for
 * whoever asked and may still read the billing. A value of the firm still between brackets: no PDF (`FIRM_INCOMPLETE`).
 */
export const billingPdfJobs = (pdf: PdfRenderer, templates: string): Record<string, JobDefinition> => {
  const render = billingTemplates(templates);
  return {
    'billing-pdf': {
      // The team in Facturation, or a creditor for its own documents in its space (lot S).
      from: ['STAFF', 'CREDITOR'],
      // Writes nothing outside: written again, the same PDF.
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const id = String(payload.request);
        // Asked by its author, who still reads it (their own rows only): then the worker writes it.
        const asApplication = await authorize(async (tx) => (await tx.billingPdf.count({ where: { id } })) === 1);
        const read = await asAuthor(async (tx) => {
          const row = await tx.billingPdf.findUnique({ where: { id }, select: { documentId: true, status: true } });
          if (!row || row.status !== 'PENDING') return null;
          if (row.documentId) return { print: await readBillingPrint(tx, row.documentId) };
          // A quote or a contract (question 300): asked by the team only, which alone reads that column; read again with its rights.
          const offer = await tx.billingPdf.findUnique({ where: { id }, select: { commercialId: true } });
          return { offer: offer?.commercialId ? await readCommercialPrint(tx, offer.commercialId) : null };
        });
        if (!read) return;
        // A creditor reads no setting: the firm, as on its statements, is read by the application once the PDF is allowed.
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const facts = { firm: Object.fromEntries(FIRM_FIELDS.map((field) => [field, settings.text('firm', 'cabinet', field)])) as Firm };
        const done = (change: { status: 'READY'; pdf: Buffer } | { status: 'FAILED'; failure: string }) =>
          asApplication((tx) =>
            tx.billingPdf.updateMany({
              where: { id, status: 'PENDING' },
              data: { ...change, pdf: change.status === 'READY' ? new Uint8Array(change.pdf) : null },
            }),
          );
        // A field left empty prints nothing in its place: as a value between brackets, no PDF.
        if (FIRM_FIELDS.some((field) => !facts.firm[field].trim())) {
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
          return;
        }
        try {
          if ('offer' in read) {
            if (!read.offer) await done({ status: 'FAILED', failure: 'NOT_AVAILABLE' });
            else await done({ status: 'READY', pdf: await pdf.render(render.offer(commercialView(read.offer, facts.firm))) });
          } else await done({ status: 'READY', pdf: await pdf.render(render.invoice(billingView(read.print, facts.firm))) });
        } catch (error) {
          if (!(error instanceof FirmIncomplete)) throw error;
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
        }
      },
    },
  };
};
