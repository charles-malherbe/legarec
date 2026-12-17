import { createHash } from 'node:crypto';
import { charteAssets } from '../../platform/pdf/charte';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { Run } from '../../platform/queue/jobs';
import type { Storage } from '../../platform/storage/storage';
import { SettingValues } from '../settings/values';
import { billingFields } from './billing-fields';
import { billingView, FIRM_FIELDS, firmOf, readBillingPrint, type BillingPrint, type Firm } from './billing-pdf.jobs';
import { commercialView, readCommercialPrint, type CommercialPrint } from './commercial-pdf';
import { legacyBillingPage, legacyCatalogueSource } from './legacy-billing';

/** The job the database lets read every document of Facturation to freeze it (`app.billing_print`, `app.billing_to_freeze`). */
export const BILLING_FREEZE_JOB = 'billing-freeze';

export interface FreezeParts {
  pdf: Pick<PdfRenderer, 'render'>;
  /** The folder `templates/pdf`: the logo and the fonts of the charte. */
  templates: string;
  storage: Pick<Storage, 'put' | 'read'>;
}
export type PrintRead = { print: BillingPrint } | { offer: CommercialPrint };
interface FrozenRow {
  id: string;
  storage_key: string | null;
  sha256: string | null;
}

/**
 * The page of a document issued before 15/12/2026 as Handlebars printed it: the version of its template it kept, or the
 * catalogue's of then (`legacy-billing.ts`, deleted in lot 5).
 */
function legacyPage(read: PrintRead, firm: Firm, templates: string): string {
  const offer = 'offer' in read;
  const pinned = offer ? read.offer.template : read.print.template;
  const code = pinned?.code ?? (offer ? (read.offer.kind === 'QUOTE' ? 'dev-amiable' : 'con-convention') : 'fac-com');
  const source = pinned?.format === 'hbs' ? pinned.source : legacyCatalogueSource(code);
  const fields = billingFields(offer ? commercialView(read.offer, firm) : billingView(read.print, firm));
  return legacyBillingPage(source, fields, charteAssets(templates));
}

/** A PDF frozen once, read back: refused if it is no longer the one written (its sha256). */
async function readFrozen(storage: Pick<Storage, 'read'>, key: string, sha256: string | null): Promise<Buffer> {
  const bytes = await storage.read(key);
  if (createHash('sha256').update(bytes).digest('hex') !== sha256) throw new Error('FROZEN_PDF_CHANGED');
  return bytes;
}

/** Rendered once, kept in the storage of the documents, then noted: a second writer reads the first one's PDF. */
async function freeze(parts: FreezeParts, asWorker: Run, frozen: string, html: string): Promise<Buffer> {
  const bytes = await parts.pdf.render(html);
  const stored = await parts.storage.put(bytes);
  const [kept] = await asWorker(
    (tx) =>
      tx.$queryRaw<{ key: string | null }[]>`SELECT app.freeze_billing_pdf(${frozen}::uuid, ${stored.key}, ${stored.sha256}, ${stored.size}::integer) AS key`,
  );
  if (!kept?.key || kept.key === stored.key) return bytes;
  return parts.storage.read(kept.key);
}

/**
 * The PDF of a document of Facturation issued before 15/12/2026 (question 458: it reprints identically), or null when the
 * document prints with React (issued since): frozen at its first reading if the night has not done it yet. `asWorker`, the
 * rights of the worker, once the task has checked that its author may read the document.
 */
export async function frozenBillingPdf(parts: FreezeParts, asWorker: Run, read: PrintRead, firm: Firm): Promise<Buffer | null> {
  const offer = 'offer' in read;
  const billing = offer ? null : read.print.id;
  const commercial = offer ? read.offer.id : null;
  const [row] = await asWorker((tx) => tx.$queryRaw<FrozenRow[]>`SELECT * FROM app.frozen_billing_pdf(${billing}::uuid, ${commercial}::uuid)`);
  if (!row) return null;
  if (row.storage_key) return readFrozen(parts.storage, row.storage_key, row.sha256);
  return freeze(parts, asWorker, row.id, legacyPage(read, firm, parts.templates));
}

/** At most this many each time: the documents of before are frozen within a few runs, without holding the worker. */
const AT_ONCE = 20;

/**
 * Freezes the PDFs of the documents of before (`billing-freeze`, every 10 minutes until none is left): each read as the
 * worker that freezes them is allowed, rendered once with its Handlebars, kept. Nothing while a value of the firm is
 * missing or between brackets: it waits for Paramètres › Cabinet, as a reprint would.
 */
export async function freezeLegacyBilling(parts: FreezeParts, asWorker: Run): Promise<number> {
  const firm = firmOf(await asWorker((tx) => SettingValues.read(tx)));
  if (FIRM_FIELDS.some((field) => !firm[field].trim())) return 0;
  const rows = await asWorker(
    (tx) =>
      tx.$queryRaw<
        { id: string; billing_document_id: string | null; commercial_document_id: string | null }[]
      >`SELECT * FROM app.billing_to_freeze(${AT_ONCE}::integer)`,
  );
  let frozen = 0;
  for (const row of rows) {
    const read: PrintRead | null = await asWorker(async (tx) => {
      if (row.billing_document_id) return { print: await readBillingPrint(tx, row.billing_document_id) };
      const offer = await readCommercialPrint(tx, row.commercial_document_id!);
      return offer ? { offer } : null;
    });
    if (!read) continue;
    try {
      await freeze(parts, asWorker, row.id, legacyPage(read, firm, parts.templates));
      frozen += 1;
    } catch (error) {
      // A value of the firm between brackets: the others would wait for it too.
      if (error instanceof FirmIncomplete) break;
      throw error;
    }
  }
  return frozen;
}
