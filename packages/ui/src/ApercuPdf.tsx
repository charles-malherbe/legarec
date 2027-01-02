import { saveFile } from '@legarec/platform';
import { createContext, use, useCallback, useState, type ReactNode } from 'react';
import css from './ApercuPdf.module.css';
import { Bouton } from './Bouton';
import { FenetreModale } from './FenetreModale';
import { VisionneuseDocument } from './VisionneuseDocument';

export interface PdfToShow {
  /** The file itself, already read from the API: « Télécharger » saves the very file shown, nothing is asked again. */
  blob: Blob;
  /** The neutral name the API gives: never a personal data. */
  name: string;
  /** What it is, in the head of the window: « Facture FA-2026-0118 ». */
  title: string;
}

/** What the viewer draws: a PDF or an image; null for anything else. */
const kindOf = ({ blob, name }: PdfToShow) =>
  blob.type.startsWith('image/') ? ('IMAGE' as const) : blob.type === 'application/pdf' || /\.pdf$/iu.test(name) ? ('PDF' as const) : null;

const ApercuContext = createContext<((file: PdfToShow) => void) | null>(null);

/** Makes `useApercuPdf()` available everywhere: a PDF just written is read over the page, then saved if one wishes (30/12/2026). */
export function ApercuPdfProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<PdfToShow | null>(null);
  const [failed, setFailed] = useState(false);
  const show = useCallback((file: PdfToShow) => {
    // A Word, CSV or Excel file has no preview: saved as before.
    if (!kindOf(file)) return savedAtOnce(file);
    setFailed(false);
    setShown(file);
  }, []);
  return (
    <ApercuContext value={show}>
      {children}
      <FenetreModale open={shown !== null} title={shown?.title ?? ''} onClose={() => setShown(null)}>
        {shown && (
          <div className={css.body}>
            <div className={css.actions}>
              <Bouton variant="primary" size="sm" icon="download" label="Télécharger" onPress={() => saveFile(shown.blob, shown.name)} />
            </div>
            {failed ? (
              <p role="alert" className={css.failed}>
                L’aperçu n’a pas pu être affiché. Le fichier est prêt : téléchargez-le pour le lire.
              </p>
            ) : (
              <VisionneuseDocument file={shown.blob} kind={kindOf(shown) ?? 'PDF'} name={shown.title} onError={() => setFailed(true)} />
            )}
          </div>
        )}
      </FenetreModale>
    </ApercuContext>
  );
}

/** Shows a PDF; where no window can be drawn, the file is saved as before. */
export function useApercuPdf(): (file: PdfToShow) => void {
  return use(ApercuContext) ?? savedAtOnce;
}
const savedAtOnce = ({ blob, name }: PdfToShow) => saveFile(blob, name);
