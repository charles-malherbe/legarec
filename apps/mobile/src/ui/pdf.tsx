import { createContext, use, useState, type ReactNode } from 'react';
import { keepFile, saveOnPhone, shareKept, viewKept, type KeptFile } from '../lib/files';
import { Sheet, useToast } from './feedback';
import { Button, Txt } from './kit';

/** `title`: what it is, at the head of the window: « Facture FA-2026-0118 ». */
export interface PdfToShow {
  name: string;
  title: string;
  bytes: Uint8Array;
}
const PdfContext = createContext<((file: PdfToShow) => void) | null>(null);

/**
 * A PDF just written (30/12/2026): « Voir » opens it in the reader of the phone, « Télécharger » saves it where one chooses,
 * « Partager » hands it over. The same bytes each time: nothing is asked again from the API.
 */
export function PdfProvider({ children }: { children: ReactNode }) {
  const [shown, setShown] = useState<{ title: string; file: KeptFile } | null>(null);
  const show = ({ name, title, bytes }: PdfToShow) => setShown({ title, file: keepFile(name, 'application/pdf', bytes) });
  return (
    <PdfContext value={show}>
      {children}
      {shown && <PdfSheet {...shown} onClose={() => setShown(null)} />}
    </PdfContext>
  );
}
export function usePdf() {
  const show = use(PdfContext);
  if (!show) throw new Error('No PdfProvider');
  return show;
}

function PdfSheet({ title, file, onClose }: { title: string; file: KeptFile; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = async (act: () => Promise<void>, failure: string) => {
    setBusy(true);
    try {
      await act();
    } catch {
      toast({ tone: 'danger', message: failure });
    } finally {
      setBusy(false);
    }
  };
  const save = () =>
    run(async () => {
      if (!(await saveOnPhone(file))) return;
      onClose();
      toast({ message: 'PDF enregistré sur le téléphone.' });
    }, 'Le PDF n’a pas pu être enregistré. Réessayez.');
  return (
    <Sheet
      title={title}
      description="Le PDF est prêt."
      onClose={onClose}
      foot={
        <>
          <Button icon="download" label="Télécharger" disabled={busy} onPress={() => void save()} />
          <Button
            look="secondary"
            icon="eye"
            label="Voir"
            disabled={busy}
            onPress={() => void run(() => viewKept(file), 'Aucune application de ce téléphone ne lit les PDF. Téléchargez-le ou partagez-le.')}
          />
        </>
      }
    >
      <Txt kind="small">« Voir » l’ouvre dans le lecteur de PDF du téléphone.</Txt>
      <Button look="link" label="Partager" disabled={busy} onPress={() => void run(() => shareKept(file), 'Le PDF n’a pas pu être partagé. Réessayez.')} />
    </Sheet>
  );
}
