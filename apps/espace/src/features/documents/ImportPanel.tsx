import { importedDocument } from '@legarec/contracts';
import { ApiError, upload } from '@legarec/platform';
import { Alerte, Bouton, DepotFichiers, useConfirm, useToast, type EtatFichier } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useRef, useState } from 'react';

/** « Déposez vos fichiers ici »: each file attached to its case by invoice number, or left to file. */
export function ImportPanel({ onImported, onFiles }: { onImported: () => Promise<unknown>; onFiles?: (count: number) => void }) {
  const confirm = useConfirm();
  const toast = useToast();
  const [files, setFiles] = useState<File[]>([]);
  const [problem, setProblem] = useState('');
  // Where each file stands once sent, by the file itself: the list may change meanwhile.
  const [sent, setSent] = useState(() => new Map<File, EtatFichier>());
  const [sending, setSending] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const toSend = files.filter((file) => !sent.get(file)?.locked);
  const mark = (file: File, state: EtatFichier) => setSent((before) => new Map(before).set(file, state));
  const importFiles = () => {
    setProblem('');
    const batch = toSend;
    confirm({
      title: `Importer ${batch.length} fichier${batch.length > 1 ? 's' : ''} ?`,
      body: 'Les fichiers sont rattachés automatiquement à leur dossier par numéro de facture. Les fichiers non reconnus restent à classer.',
      confirmLabel: 'Importer',
      details: batch.map((file) => ({ k: 'Fichier', v: file.name })),
      onConfirm: async () => {
        // Each file is received on its own and says where it stands: one that fails never stops the others, and the
        // ones already sent are never sent twice (03/12/2026).
        setSending(true);
        let attached = 0;
        let filed = 0;
        let failed = 0;
        for (const file of batch) {
          mark(file, { label: 'Envoi…', tone: 'info', locked: true });
          try {
            const { status } = await upload(importedDocument, '/documents/import', file);
            if (status === 'ATTACHED') attached += 1;
            else filed += 1;
            mark(
              file,
              status === 'ATTACHED' ? { label: 'Rattaché au dossier', tone: 'success', locked: true } : { label: 'À classer', tone: 'warning', locked: true },
            );
          } catch (error) {
            failed += 1;
            mark(file, { label: error instanceof ApiError && error.status === 415 ? 'Format refusé' : 'Échec', tone: 'danger' });
          }
        }
        setSending(false);
        if (attached + filed > 0) toast({ message: `Fichiers importés : ${attached} rattaché${attached > 1 ? 's' : ''}, ${filed} à classer.` });
        if (failed > 0)
          setProblem(
            `${failed} fichier${failed > 1 ? 's' : ''} en échec, ${failed > 1 ? 'restés' : 'resté'} dans la liste : réessayez pour ${failed > 1 ? 'ceux-là' : 'celui-là'} seulement, ou retirez-${failed > 1 ? 'les' : 'le'}.`,
          );
        await onImported();
      },
    });
  };
  return (
    <div ref={panel} id="import-documents" className={layout.stack}>
      <DepotFichiers
        label="Déposez vos fichiers ici"
        hint="PDF, Word, images · 25 Mo max. Rattachement automatique au dossier par n° de facture."
        accept=".pdf,.docx,.png,.jpg,.jpeg"
        maxMb={25}
        multiple
        wholePage
        files={files}
        onChange={(next) => {
          setFiles(next);
          onFiles?.(next.length);
          // Dropped elsewhere on the page, or chosen from its title: the list and « Importer » come into view.
          if (next.length > files.length) requestAnimationFrame(() => panel.current?.scrollIntoView({ block: 'nearest' }));
        }}
        states={files.map((file) => sent.get(file))}
        busy={sending}
      />
      {problem && <Alerte tone="danger" compact text={problem} />}
      {toSend.length > 0 && <Bouton full icon="upload" loading={sending} label={`Importer (${toSend.length})`} onPress={importFiles} />}
      {!sending && files.length > toSend.length && (
        <Bouton
          variant="link"
          size="sm"
          label="Effacer les fichiers importés"
          onPress={() => {
            setFiles(toSend);
            onFiles?.(toSend.length);
            setProblem('');
          }}
        />
      )}
    </div>
  );
}
