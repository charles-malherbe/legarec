import { billingPdfAsked } from '@legarec/contracts';
import { usePreparedPdf } from '../../lib/usePreparedPdf';

/** « PDF » of an invoice, a credit note, a quote or a contract, under a name that carries its number only. */
export function useBillingPdf(documentId: string, title: string) {
  const { prepare, pending } = usePreparedPdf();
  const open = () => void prepare(title, documentId, billingPdfAsked, `/billing/${documentId}/pdf`, undefined, (id) => `/billing/pdfs/${id}/file`);
  return { open, busy: pending === documentId };
}
