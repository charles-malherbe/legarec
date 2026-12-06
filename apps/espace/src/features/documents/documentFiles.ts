import type { DocumentCategory, DocumentItem } from '@legarec/contracts';
import { download, saveFile } from '@legarec/platform';
import type { Tone } from '@legarec/ui';

/** The colour of each category, on the badge of its documents. */
export const CATEGORY_TONE: Record<DocumentCategory, Tone> = {
  REMINDER_LETTER: 'info',
  FORMAL_NOTICE: 'warning',
  PAYMENT_PLAN: 'success',
  INVOICE: 'marine',
  EVIDENCE: 'neutral',
  COURT: 'danger',
  REMITTANCE: 'teal',
  RECEIPT: 'success',
};

/** Saves a document on this computer: read once ClamAV found it clean, until then the API answers 409. */
export async function saveDocument(item: Pick<DocumentItem, 'id'>) {
  const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/file`);
  saveFile(blob, name);
}
