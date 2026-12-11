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

/** A proof of sending (11/12/2026): each reading is noted in the audit. */
export const proofPath = (id: string) => `/documents/${encodeURIComponent(id)}/proof`;
export async function saveProof(id: string) {
  const { blob, name } = await download(proofPath(id));
  saveFile(blob, name);
}

/** Saves a document on this computer: read once ClamAV found it clean, until then the API answers 409. */
export async function saveDocument(item: Pick<DocumentItem, 'id'>) {
  const { blob, name } = await download(`/documents/${encodeURIComponent(item.id)}/file`);
  saveFile(blob, name);
}
