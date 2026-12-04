import { billingPdfAsked, statementPdfAsked } from '@legarec/contracts';
import { download, saveFile } from '@legarec/platform';
import { useToast } from '@legarec/ui';
import { useState } from 'react';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';

const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);

/**
 * A PDF the worker writes (invoice, credit note, statement): asked, then read once ready (a few seconds at most), saved under
 * the name the API gives. `pending`: the key of what is being prepared, to show its button as loading.
 */
function usePreparedPdf() {
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const told = (message: string) => toast({ message, tone: 'danger' });
  const prepare = async (key: string, schema: z.ZodType<{ id: string }>, ask: string, body: unknown, fileOf: (id: string) => string) => {
    setPending(key);
    try {
      const { id } = await api(schema, ask, body === undefined ? { method: 'POST' } : { method: 'POST', body });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { blob, name } = await download(fileOf(id));
          saveFile(blob, name);
          return;
        } catch (error) {
          if (codeOf(error) !== 'NOT_READY') throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      told('Le PDF n’est pas prêt. Réessayez dans un instant.');
    } catch (error) {
      told(
        codeOf(error) === 'FIRM_INCOMPLETE'
          ? 'Des valeurs du cabinet sont encore vides ou entre crochets (Paramètres › Cabinet) : complétez-les avant le PDF.'
          : 'Le PDF n’a pas pu être préparé. Réessayez dans un instant.',
      );
    } finally {
      setPending(null);
    }
  };
  return { prepare, pending };
}

/** « PDF » of an invoice or a credit note, under a name that carries its number only. */
export function useBillingPdf() {
  const { prepare, pending } = usePreparedPdf();
  const fetchPdf = (documentId: string) => prepare(documentId, billingPdfAsked, `/billing/${documentId}/pdf`, undefined, (id) => `/billing/pdfs/${id}/file`);
  return { fetchPdf, pending };
}

/** « Relevé » of a creditor for a period, in PDF, under the name of its period. */
export function useStatementPdf() {
  const { prepare, pending } = usePreparedPdf();
  const fetchStatement = (key: string, creditorId: string, period: { from: string; to: string; batchId?: string }) =>
    prepare(key, statementPdfAsked, '/remittances/statements', { creditorId, ...period }, (id) => `/remittances/statements/${id}/file`);
  return { fetchStatement, pending };
}
