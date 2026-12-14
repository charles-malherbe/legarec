import { previewable, TEMPLATE_SAMPLES } from '@legarec/contracts/templateCatalogue';
import { signatureImage } from '../../letters/layout';
import type { Storage } from '../../platform/storage/storage';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition } from '../../platform/queue/jobs';
import { samplePrint } from '../remittances/billing-fields';
import { billingPage, firmOf } from '../remittances/billing-pdf.jobs';
import { SettingValues } from '../settings/values';
import type { TemplateEngine } from './engine';
import { exampleData, servedTemplate } from './template-test.jobs';

/**
 * « Télécharger l’aperçu (PDF) » of a template: its version in service, filled with an example of the preview and the values
 * of the firm, written by Chromium as a letter is (layout `letter.hbs`, signature and charte), an e-mail as it is, an invoice,
 * a quote or a contract as its PDF (`billing/page.hbs`).
 * Nothing of a real case. The row of the request says when it is written, or why it is not.
 */
export const templatePreviewJobs = (pdf: PdfRenderer, engine: TemplateEngine, storage: Pick<Storage, 'serverOnly'>): Record<string, JobDefinition> => {
  return {
    'template-preview': {
      from: ['STAFF'],
      // Writes nothing outside: written again, the same PDF.
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const id = String(payload.preview);
        // Asked by its author, who still reads it (their own rows only): then the worker writes it.
        const asApplication = await authorize(async (tx) => (await tx.templatePreview.count({ where: { id } })) === 1);
        const facts = await asAuthor(async (tx) => {
          const row = await tx.templatePreview.findUnique({ where: { id }, select: { templateCode: true, sample: true, status: true } });
          if (!row || row.status !== 'PENDING') return null;
          return { row, served: await servedTemplate(tx, row.templateCode), settings: await SettingValues.read(tx) };
        });
        if (!facts) return;
        const done = (change: { status: 'READY'; pdf: Buffer } | { status: 'FAILED'; failure: string }) =>
          asApplication((tx) =>
            tx.templatePreview.updateMany({
              where: { id, status: 'PENDING' },
              data: { ...change, pdf: change.status === 'READY' ? new Uint8Array(change.pdf) : null },
            }),
          );
        const { row, served, settings } = facts;
        if (!served || !previewable(served.item) || !TEMPLATE_SAMPLES[row.sample]) {
          await done({ status: 'FAILED', failure: 'NOT_AVAILABLE' });
          return;
        }
        if (served.item.kind === 'INVOICE' || served.item.kind === 'CONTRACT') {
          // An invoice, a quote or a contract (13/12/2026): the example as an issued document, printed as one.
          let page: string;
          try {
            page = billingPage(engine, samplePrint(served.item, row.sample), firmOf(settings), { source: served.source });
          } catch {
            await done({ status: 'FAILED', failure: 'UNREADABLE_MESSAGE' });
            return;
          }
          try {
            await done({ status: 'READY', pdf: await pdf.render(page) });
          } catch (error) {
            if (!(error instanceof FirmIncomplete)) throw error;
            await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
          }
          return;
        }
        const email = served.item.kind === 'EMAIL';
        // A letter is signed as it would leave: with the image of the Directeur signataire, if there is one (question 308).
        const data = {
          ...exampleData(row.sample, (field) => settings.text('firm', 'cabinet', field)),
          ...(email ? {} : { signature: { image: await signatureImage(asApplication, storage) } }),
        };
        let html: string;
        try {
          // The engine of the preview of the espace (13/12/2026): what is shown there is what Chromium writes here.
          ({ html } = engine.document({
            kind: email ? 'EMAIL' : 'LETTER',
            source: served.source,
            subject: served.item.subject ?? served.item.name,
            data,
            address: (TEMPLATE_SAMPLES[row.sample]!.values['debiteur.adresse'] ?? '').split('\n'),
            reference: TEMPLATE_SAMPLES[row.sample]!.values['dossier.reference'] ?? '',
          }));
        } catch {
          await done({ status: 'FAILED', failure: 'UNREADABLE_MESSAGE' });
          return;
        }
        try {
          await done({ status: 'READY', pdf: await pdf.render(html) });
        } catch (error) {
          if (!(error instanceof FirmIncomplete)) throw error;
          // A value of the firm, or a text of the template, still between brackets: no PDF carries it.
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
        }
      },
    },
  };
};
