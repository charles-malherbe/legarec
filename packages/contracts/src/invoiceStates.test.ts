import { expect, it } from 'vitest';
import { invoiceStatesFor } from './creditors';

it('offers an invoice the statuses that say something true of it (21/12/2026)', () => {
  const offered = (invoice: Parameters<typeof invoiceStatesFor>[0]) => invoiceStatesFor(invoice);
  expect(offered({ state: 'TO_PROCESS', left: 100, paid: 0 })).not.toContain('PARTIAL');
  expect(offered({ state: 'IN_PROGRESS', left: 60, paid: 40 })).toContain('PARTIAL');
  // Paid, nothing is left to cancel nor to give up on.
  expect(offered({ state: 'SETTLED', left: 0, paid: 100 })).not.toEqual(expect.arrayContaining(['CREDITED']));
  expect(offered({ state: 'SETTLED', left: 0, paid: 100 })).not.toContain('WRITTEN_OFF');
  // Written off after a payment: back to what it was, or to a credit note.
  expect(offered({ state: 'WRITTEN_OFF', left: 0, paid: 40 })).toEqual(expect.arrayContaining(['PARTIAL', 'CREDITED', 'WRITTEN_OFF']));
});
