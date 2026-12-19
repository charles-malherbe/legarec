import { ApiError, download } from '@legarec/platform';
import { Bouton, BoutonTelechargement, FenetreModale, useToast, VisionneuseDocument } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useState } from 'react';
import { proofPath } from './documentFiles';
import css from './Documents.module.css';

/** The signed acknowledgment shown in a window: which one, and what names it (never in the address). */
export interface Acknowledgment {
  id: string;
  /** The reference of the case the letter was sent for. */
  reference?: string;
  /** The letter and its date, under the title. */
  letter?: string;
}

/**
 * The link « Copier le lien » gives (19/12/2026): the page « Suivi des courriers » of the espace, which opens this window.
 * Only the opaque id of the file: never a name, a reference nor a code. It never expires and gives nothing by itself: the
 * API reads the file for a signed-in account that reads its case, and notes each reading in the audit.
 */
export const ACKNOWLEDGMENT_PARAM = 'accuse';
export const acknowledgmentLink = (id: string) =>
  new URL(`/documents/courriers?${new URLSearchParams({ [ACKNOWLEDGMENT_PARAM]: id })}`, window.location.origin).href;

type Shown = { kind: 'loading' } | { kind: 'ready'; file: Blob } | { kind: 'problem'; status: number | null };
const PROBLEMS = {
  409: { title: 'Accusé de réception disponible après l’analyse', text: 'L’antivirus analyse encore ce fichier : réessayez dans un instant.' },
  404: { title: 'Accusé de réception introuvable', text: 'Ce fichier n’existe plus, ou il concerne un dossier auquel vous n’avez pas accès.' },
  other: { title: 'L’accusé de réception n’a pas pu être affiché', text: 'La connexion a peut-être été coupée : réessayez dans un instant.' },
} as const;
const isImage = (file: Blob) => file.type.startsWith('image/');
/** A neutral name, the same for every acknowledgment: nothing of the debtor nor of the case. */
const fileName = (file: Blob) => `accuse-de-reception.${isImage(file) ? file.type.slice('image/'.length).replace('jpeg', 'jpg') : 'pdf'}`;

/**
 * « Voir l’accusé de réception » (19/12/2026, user's request): the signed acknowledgment of a registered letter in a window
 * over the page, a PDF or an image, with « Copier le lien » and « Télécharger ». The file is read once, when the window
 * opens: each reading is noted in the audit by the API, and « Télécharger » saves the very file shown.
 */
export function AcknowledgmentWindow({ shown, onClose }: { shown: Acknowledgment | null; onClose: () => void }) {
  return (
    <FenetreModale
      open={shown !== null}
      size="page"
      title={shown?.reference ? `Accusé de réception · ${shown.reference}` : 'Accusé de réception'}
      description={shown?.letter ?? 'Lettre recommandée avec accusé de réception'}
      onClose={onClose}
    >
      {shown && <AcknowledgmentBody key={shown.id} id={shown.id} />}
    </FenetreModale>
  );
}

function AcknowledgmentBody({ id }: { id: string }) {
  const toast = useToast();
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  useEffect(() => {
    const stop = new AbortController();
    download(proofPath(id), undefined, { signal: stop.signal }).then(
      ({ blob }) => stop.signal.aborted || setShown({ kind: 'ready', file: blob }),
      (error: unknown) => stop.signal.aborted || setShown({ kind: 'problem', status: error instanceof ApiError ? error.status : null }),
    );
    return () => stop.abort();
  }, [id, attempt]);
  const retry = () => {
    setShown({ kind: 'loading' });
    setAttempt((value) => value + 1);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(acknowledgmentLink(id));
      toast({ message: 'Lien copié. Il n’ouvre cet accusé de réception que pour un compte connecté qui a accès au dossier.' });
    } catch {
      toast({ message: 'Le lien n’a pas pu être copié. Réessayez dans un instant.' });
    }
  };
  const problem = shown.kind === 'problem' ? (shown.status === 409 || shown.status === 404 ? PROBLEMS[shown.status] : PROBLEMS.other) : null;
  return (
    <div className={css.acknowledgment}>
      <div className={layout.inline}>
        <Bouton variant="secondary" size="sm" icon="link" label="Copier le lien" onPress={() => void copy()} />
        <BoutonTelechargement
          variant="secondary"
          size="sm"
          label="Télécharger"
          disabled={shown.kind !== 'ready'}
          data={shown.kind === 'ready' ? shown.file : ''}
          fileName={shown.kind === 'ready' ? fileName(shown.file) : undefined}
        />
      </div>
      {shown.kind === 'loading' && (
        <div className={css.viewer}>
          <span role="status" className={layout.hint}>
            Chargement de l’accusé de réception…
          </span>
        </div>
      )}
      {problem && (
        <div className={css.viewer} role="alert">
          <strong>{problem.title}</strong>
          <span className={layout.hint}>{problem.text}</span>
          {shown.kind === 'problem' && shown.status !== 404 && <Bouton variant="secondary" size="sm" label="Réessayer" onPress={retry} />}
        </div>
      )}
      {shown.kind === 'ready' && (
        <VisionneuseDocument
          file={shown.file}
          kind={isImage(shown.file) ? 'IMAGE' : 'PDF'}
          name="Accusé de réception signé"
          onError={() => setShown({ kind: 'problem', status: null })}
        />
      )}
    </div>
  );
}
