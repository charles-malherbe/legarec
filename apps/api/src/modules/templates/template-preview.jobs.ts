import { previewable, TEMPLATE_SAMPLES } from '@legarec/contracts/templateCatalogue';
import { letterBlocks, letterLayout, signatureImage } from '../../letters/layout';
import type { Storage } from '../../platform/storage/storage';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition } from '../../platform/queue/jobs';
import { SettingValues } from '../settings/values';
import { exampleData, servedTemplate } from './template-test.jobs';

/** The body of a full page: the source of a letter is one, checked when it was imported (no script, nothing from elsewhere). */
const bodyOf = (html: string) => /<body[^>]*>([\s\S]*)<\/body>/iu.exec(html)?.[1] ?? html;
const MODES: Record<string, string> = { LETTER: 'Courrier simple', EMAIL: 'E-mail' };

/**
 * « Télécharger l’aperçu (PDF) » of a template: its version in service, filled with an example of the preview and the values
 * of the firm, written by Chromium as a letter is (layout `letter.hbs`, signature and charte), an e-mail as it is.
 * Nothing of a real case. The row of the request says when it is written, or why it is not.
 */
export const templatePreviewJobs = (pdf: PdfRenderer, templates: string, storage: Pick<Storage, 'serverOnly'>): Record<string, JobDefinition> => {
  const letters = letterLayout(templates);
  // An e-mail quotes the blocks without the signature of a letter.
  const emails = letterBlocks(templates);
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
        const email = served.item.kind === 'EMAIL';
        // A letter is signed as it would leave: with the image of the Directeur signataire, if there is one (question 308).
        const data = {
          ...exampleData(row.sample, (field) => settings.text('firm', 'cabinet', field)),
          ...(email ? {} : { signature: { image: await signatureImage(asApplication, storage) } }),
        };
        let html: string;
        const engine = email ? emails : letters.engine;
        try {
          const subject = engine.compile((served.item.subject ?? served.item.name).replace(/\{([^{}\s]+)\}/gu, '{{$1}}'), { noEscape: true })(data);
          const address = (TEMPLATE_SAMPLES[row.sample]!.values['debiteur.adresse'] ?? '').split('\n');
          const filled = engine.compile(served.source)({
            ...data,
            lettre: { objet: subject, mode: MODES[served.item.kind] ?? MODES.LETTER, adresse: address },
          });
          html = email
            ? filled
            : letters.page({
                content: bodyOf(filled),
                lettre: { objet: subject },
                dossier: { reference: TEMPLATE_SAMPLES[row.sample]!.values['dossier.reference'] ?? '' },
              });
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
