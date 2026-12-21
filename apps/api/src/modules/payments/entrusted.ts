import type { InvoiceState } from '@legarec/contracts';

/** What `entrustedOf` reads of an invoice. */
export const ENTRUSTED = { principalCents: true, waivedCents: true, state: true } as const;
/**
 * What the creditor entrusted with an invoice, in cents (21/12/2026): its principal, what was written off of it included,
 * so that a recovery rate never rises by giving up; not what the creditor cancelled by a credit note.
 */
export const entrustedOf = (invoice: { principalCents: number; waivedCents: number; state: InvoiceState }) =>
  invoice.principalCents + (invoice.state === 'WRITTEN_OFF' ? invoice.waivedCents : 0);
