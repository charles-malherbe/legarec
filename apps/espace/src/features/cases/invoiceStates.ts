import { INVOICE_STATE_LABELS, invoiceState, type InvoiceState } from '@legarec/contracts';
import type { Tone } from '@legarec/ui';

/** The colour of each status of an invoice (17/12/2026), the same on the case page and on the creditor page. */
export const INVOICE_STATE_TONES: Record<InvoiceState, Tone> = {
  TO_PROCESS: 'warning',
  IN_PROGRESS: 'info',
  PARTIAL: 'info',
  SETTLED: 'success',
  PROMISE: 'violet',
  PLAN: 'teal',
  DUPLICATE_REQUEST: 'neutral',
  DISPUTED: 'danger',
  CREDITED: 'neutral',
  WRITTEN_OFF: 'neutral',
};
/** The statuses in the order of the user, then the three added with their agreement (21/12/2026), for a list to choose from. */
export const INVOICE_STATE_OPTIONS = invoiceState.options.map((value) => ({ value, label: INVOICE_STATE_LABELS[value] }));
export const invoiceStateOf = (state: InvoiceState) => ({ label: INVOICE_STATE_LABELS[state], tone: INVOICE_STATE_TONES[state] });
