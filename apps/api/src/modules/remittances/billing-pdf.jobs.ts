import { formatCents, formatSiren, type Zones } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import type { RateLimit } from '../../platform/limits/rate-limits';
import type { Outbox } from '../../platform/queue/outbox';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition, Run } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { SettingValues } from '../settings/values';
import { TemplateEngine } from '../templates/engine';
import { billingFields, familyOf, lineView, onModels, printedZones, SAMPLE_ID, vatRate, type PinnedTemplate, type PrintedLine } from './billing-fields';
import { frozenBillingPdf } from './billing-freeze';
import { FACTUR_X_SINCE, facturXml, withFacturX } from './factur-x';
import { commercialFileName, commercialView, readCommercialPrint, type CommercialPrint } from './commercial-pdf';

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
  /** `template`: « avoir », a credit note issued since 24/12/2026 while the catalogue's template was in service. */
  snapshot: { firm?: Record<string, string>; client?: Party; template?: string } | null;
  client: Party;
  corrected: { number: string; issuedOn: string } | null;
  settledOn: string | null;
  /** How an invoice typed by hand was settled, noted by hand. */
  settledBy: 'CHEQUE' | 'TRANSFER' | null;
  coversUntil: string | null;
  lines: PrintedLine[];
  /** The version of its template kept at its issuance (13/12/2026), a credit note that of the invoice it corrects; null: the catalogue's. */
  template: PinnedTemplate | null;
}

/** What the firm prints on its invoices, from Paramètres › Cabinet: nothing in the code. */
export const FIRM_FIELDS = ['name', 'address', 'phone', 'siren', 'vat', 'rcs', 'legalForm', 'lateRate'] as const;
/** And its e-mail (« E-mail administratif »), in its frame and where a template asks for it (`{{cabinet.email}}`), never required. */
export type Firm = Record<(typeof FIRM_FIELDS)[number], string> & { email?: string };

/** The PDF of an invoice or a credit note, read by whoever may read the billing. */
export const readBillingPrint = async (tx: Transaction, id: string): Promise<BillingPrint> => {
  const [row] = await tx.$queryRaw<{ data: BillingPrint }[]>`SELECT app.billing_print(${id}::uuid) AS data`;
  return row!.data;
};

const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const FOLLOW_UPS = {
  NEXT_REMITTANCE: () => 'Montant ajouté à votre prochain reversement.',
  TRANSFER: () => 'Montant remboursé par virement.',
  DEDUCTED: (invoice: string) => `Montant déduit de la facture ${invoice}.`,
} as const;
/** The same, as the cabinet's model of credit note says it. */
const SETTLEMENTS = {
  NEXT_REMITTANCE: () => 'Le montant de cet avoir est ajouté à votre prochain reversement.',
  TRANSFER: () => 'Le montant de cet avoir est remboursé par virement.',
  DEDUCTED: (invoice: string) => `Le montant de cet avoir est déduit de la facture ${invoice}.`,
} as const;
/** A credit note issued from this day follows the cabinet's model of 29/12/2026; one issued before reprints as it left. */
const DETAILED_CREDIT_SINCE = '2026-12-30';

/**
 * What an invoice or a credit note prints, before `billingFields` names it as the templates do: a credit note prints the firm
 * and the client as they were at its issuance.
 */
export function billingView(print: BillingPrint, current: Firm) {
  const credit = print.kind === 'CREDIT_NOTE';
  const byHand = !credit && print.dueOn !== null;
  // The firm and the client as they were at the issuance, when kept (question 249): every document since then; an invoice
  // of commission validated before, or while the firm was incomplete, prints those of the day.
  const kept = print.snapshot?.firm ?? {};
  // Its e-mail since 26/12/2026 only, as the quantities: a document of before had none, and reprints unchanged.
  const recent = print.lines.some((line) => line.quantity !== undefined);
  const firm = {
    ...(Object.fromEntries(FIRM_FIELDS.map((field) => [field, kept[field] ?? current[field]])) as Firm),
    email: kept.email ?? (recent && !print.snapshot?.firm ? (current.email ?? '') : ''),
  };
  const client = print.snapshot?.client ?? print.client;
  // The flat-rate compensation of 40 € is owed between professionals only (13/12/2026): a client with a SIREN.
  const professional = Boolean(client.siren?.trim());
  const notes: string[] = [];
  const detailed = credit && (print.id === SAMPLE_ID || print.issuedOn >= DETAILED_CREDIT_SINCE);
  if (detailed) {
    // Printed in their own places: `motive` and `settlement`.
  } else if (credit) {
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
    // The period of a commission: « jusqu’au 14/11/2026 ».
    coversUntil: !credit && print.coversUntil ? day(print.coversUntil) : '',
    dueOn: byHand ? day(print.dueOn!) : '',
    lines: print.lines.map(lineView),
    totals: {
      net: money(print.net),
      vat: money(print.vat),
      vatRate: vatRate(print.net, print.vat),
      gross: money(print.gross),
      // « Net à payer TTC » of the cabinet's model of invoice (06/12/2026).
      label: credit ? 'Total de l’avoir TTC' : 'Net à payer TTC',
    },
    notes,
    onModels: onModels(print),
    detailed,
    motive: detailed && print.reason ? `Motif de l’avoir : ${print.reason}` : '',
    settlement: detailed && print.followUp ? SETTLEMENTS[print.followUp](print.corrected?.number ?? '') : '',
    // The mentions of the screen « Facturation » (maquette), with the values of the firm: the terms of payment of an invoice
    // (none for a credit note), then the identity of the firm.
    terms: credit
      ? ''
      : `${byHand ? 'Paiement à 30 jours, par virement ou par chèque.' : 'Paiement à 30 jours, ou par déduction du reversement.'} Pénalités de retard : ${firm.lateRate}.${professional ? ' Indemnité forfaitaire pour frais de recouvrement : 40 € (article L441-10 du Code de commerce).' : ''} Escompte pour paiement anticipé : néant. Catégorie de l’opération : prestation de services.`,
    identity,
  };
}

/**
 * The page of an invoice, a credit note, a quote or a contract (13/12/2026; React since 15/12/2026): the zones of the version
 * of the template of Paramètres › Modèles it kept at its issuance (`fac-com`, `avoir`, `dev-amiable`,
 * `con-convention`), or the catalogue's for one issued while the catalogue was in service, filled by `billingFields`. A
 * document issued before 15/12/2026 never comes here: its PDF is frozen (`billing-freeze.ts`).
 */
export function billingPage(
  engine: Pick<TemplateEngine, 'billing'>,
  read: { print: BillingPrint } | { offer: CommercialPrint },
  firm: Firm,
  /** The preview of Paramètres › Modèles: the zones asked, each value marked with its field if wanted. */
  preview: { zones?: Zones; highlight?: boolean } = {},
): string {
  const offer = 'offer' in read;
  const kept = offer
    ? printedZones(read.offer.template, read.offer.kind === 'QUOTE' ? 'dev-amiable' : 'con-convention')
    : // Issued while the catalogue was in service, it kept no version. A credit note of before 24/12/2026 prints as the invoice.
      printedZones(read.print.template, read.print.snapshot?.template === 'avoir' ? 'avoir' : 'fac-com');
  const zones = preview.zones ?? kept.zones;
  const fields = billingFields(offer ? commercialView(read.offer, firm) : billingView(read.print, firm));
  return engine.billing({ family: familyOf(read), zones, ...fields }, preview.highlight).html;
}

/** The PDF of a document that prints with React: an invoice or a credit note issued since 31/12/2026 carries its data (Factur-X). */
export async function billingPdf(
  pdf: Pick<PdfRenderer, 'render'>,
  engine: Pick<TemplateEngine, 'billing'>,
  read: { print: BillingPrint } | { offer: CommercialPrint },
  firm: Firm,
): Promise<Buffer> {
  const page = await pdf.render(billingPage(engine, read, firm));
  if ('offer' in read || read.print.issuedOn < FACTUR_X_SINCE) return page;
  const view = billingView(read.print, firm);
  const xml = facturXml(read.print, view.firm, view.terms || view.settlement);
  return xml ? withFacturX(page, xml, read.print, view.firm.name) : page;
}

/** The values of Paramètres › Cabinet an invoice prints. */
export const firmOf = (settings: SettingValues): Firm => ({
  ...(Object.fromEntries(FIRM_FIELDS.map((field) => [field, settings.text('firm', 'cabinet', field)])) as Firm),
  email: settings.text('firm', 'cabinet', 'billingEmail'),
});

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
export function billingPdfWriter(pdf: Pick<PdfRenderer, 'render'>, templates: string, storage?: Pick<Storage, 'put' | 'read'>) {
  const engine = new TemplateEngine(templates);
  return async (asAuthor: Run, asApplication: Run, id: string): Promise<{ bytes: Buffer; name: string } | 'FIRM_INCOMPLETE'> => {
    const facts = await asAuthor(async (tx) => {
      const settings = await SettingValues.read(tx);
      const firm = firmOf(settings);
      // A quote or a contract (question 300), or else an invoice or a credit note.
      const offer = await readCommercialPrint(tx, id);
      return { offer, print: offer ? null : await readBillingPrint(tx, id), firm };
    });
    if (FIRM_FIELDS.some((field) => !facts.firm[field].trim())) return 'FIRM_INCOMPLETE';
    const read = facts.offer ? { offer: facts.offer } : { print: facts.print! };
    const name = facts.offer ? commercialFileName(facts.offer) : billingFileName(facts.print!);
    try {
      // A document issued before 15/12/2026: its PDF frozen once (question 458).
      const frozen = storage ? await frozenBillingPdf({ pdf, templates, storage }, asApplication, read, facts.firm) : null;
      if (frozen) return { bytes: frozen, name };
      return { bytes: await billingPdf(pdf, engine, read, facts.firm), name };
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
export const billingPdfJobs = (pdf: Pick<PdfRenderer, 'render'>, templates: string, storage: Pick<Storage, 'put' | 'read'>): Record<string, JobDefinition> => {
  const engine = new TemplateEngine(templates);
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
        const facts = { firm: firmOf(settings) };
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
        if ('offer' in read && !read.offer) {
          await done({ status: 'FAILED', failure: 'NOT_AVAILABLE' });
          return;
        }
        const printed = 'offer' in read ? { offer: read.offer! } : read;
        let bytes: Buffer;
        try {
          // A document issued before 15/12/2026: its PDF frozen once, read again (question 458); since, React.
          bytes =
            (await frozenBillingPdf({ pdf, templates, storage }, asApplication, printed, facts.firm)) ?? (await billingPdf(pdf, engine, printed, facts.firm));
        } catch (error) {
          if (!(error instanceof FirmIncomplete)) throw error;
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
          return;
        }
        await done({ status: 'READY', pdf: bytes });
      },
    },
  };
};
