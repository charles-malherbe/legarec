import { billingPdfAsked, billingRecipients, statementPdfAsked, type BillingRecipients } from '@legarec/contracts';
import { download } from '@legarec/platform';
import { useApercuPdf, useToast } from '@legarec/ui';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { api, ApiError } from '../../app/api';

const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);

/**
 * A PDF the worker writes (invoice, credit note, statement): asked, then read once ready (a few seconds at most), then
 * shown over the page, where « Télécharger » saves it under the name the API gives (30/12/2026). `title`: what the window says. `pending`: the key of what is being prepared, to show its button as loading.
 */
function usePreparedPdf() {
  const toast = useToast();
  const show = useApercuPdf();
  const [pending, setPending] = useState<string | null>(null);
  const told = (message: string) => toast({ message, tone: 'danger' });
  const prepare = async (title: string, key: string, schema: z.ZodType<{ id: string }>, ask: string, body: unknown, fileOf: (id: string) => string) => {
    setPending(key);
    try {
      const { id } = await api(schema, ask, body === undefined ? { method: 'POST' } : { method: 'POST', body });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { blob, name } = await download(fileOf(id));
          show({ blob, name, title });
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

/** « PDF » of an invoice, a credit note, a quote or a contract, under a name that carries its number only. */
export function useBillingPdf() {
  const { prepare, pending } = usePreparedPdf();
  const fetchPdf = (documentId: string, title: string) =>
    prepare(title, documentId, billingPdfAsked, `/billing/${documentId}/pdf`, undefined, (id) => `/billing/pdfs/${id}/file`);
  return { fetchPdf, pending };
}

/** « Générer le PDF » of Rapports (question 272): the period and the creditor of the screen, under a neutral name. */
export function useReportPdf() {
  const { prepare, pending } = usePreparedPdf();
  // A template of the reports (17/12/2026), or the standard report without one.
  const fetchReport = (creditor: string, period: 'month' | 'quarter' | 'year', template?: string) =>
    prepare(
      'Rapport d’activité',
      'report',
      statementPdfAsked,
      '/reports/pdf',
      { creditor, period, ...(template ? { template } : {}) },
      (id) => `/reports/pdfs/${id}/file`,
    );
  return { fetchReport, pending: pending === 'report' };
}

/** « Relevé » of a creditor for a period, in PDF, under the name of its period. */
export function useStatementPdf() {
  const { prepare, pending } = usePreparedPdf();
  const fetchStatement = (key: string, creditorId: string, period: { from: string; to: string; batchId?: string }) =>
    prepare('Relevé du créancier', key, statementPdfAsked, '/remittances/statements', { creditorId, ...period }, (id) => `/remittances/statements/${id}/file`);
  return { fetchStatement, pending };
}

/** What the messagerie receives to send a document of the billing: never in the address, only in the history state. */
export interface DocumentToSend extends BillingRecipients {
  id: string;
  kind: 'INVOICE' | 'CREDIT_NOTE' | 'QUOTE' | 'CONTRACT';
}
/** The word that names it in the subject of the message. */
export const DOCUMENT_WORDS: Record<DocumentToSend['kind'], string> = { INVOICE: 'Facture', CREDIT_NOTE: 'Avoir', QUOTE: 'Devis', CONTRACT: 'Contrat' };

/**
 * « Envoyer » an invoice, a credit note, a quote or a contract to its creditor (V3, question 300): the contacts of the creditor are read, then the messagerie
 * opens a message from one's own OVH mailbox with the PDF joined. Without a contact, nothing opens.
 */
export function useSendDocument() {
  const toast = useToast();
  const navigate = useNavigate();
  const [pending, setPending] = useState<string | null>(null);
  const send = async (id: string, kind: DocumentToSend['kind']) => {
    setPending(id);
    try {
      const found = await api(billingRecipients, `/billing/${id}/recipients`);
      if (found.contacts.length === 0) {
        toast({ message: 'Ce créancier n’a aucun contact : ajoutez-en un sur sa fiche avant l’envoi.', tone: 'danger' });
        return;
      }
      const document: DocumentToSend = { ...found, id, kind };
      await navigate('/e-mails', { state: { document } });
    } catch {
      toast({ message: 'Les contacts du créancier n’ont pas pu être lus. Réessayez dans un instant.', tone: 'danger' });
    } finally {
      setPending(null);
    }
  };
  return { send, pending };
}
