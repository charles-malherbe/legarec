import { billingPdfAsked } from '@legarec/contracts';
import { download, saveFile } from '@legarec/platform';
import { useToast } from '@legarec/ui';
import { useState } from 'react';
import { api, ApiError } from '../../app/api';

const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);

/**
 * « PDF » of an invoice or a credit note: asked, written by the worker, then read once ready (a few seconds at most), under
 * a name that carries its number only. `pending`: the document being prepared, to show the button as loading.
 */
export function useBillingPdf() {
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const told = (message: string) => toast({ message, tone: 'danger' });
  const fetchPdf = async (documentId: string) => {
    setPending(documentId);
    try {
      const { id } = await api(billingPdfAsked, `/billing/${documentId}/pdf`, { method: 'POST' });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { blob, name } = await download(`/billing/pdfs/${id}/file`);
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
  return { fetchPdf, pending };
}
