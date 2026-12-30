import type { DocumentItem } from '@legarec/contracts';
import { ApiError, download, nativeHost } from '@legarec/platform';
import { Bouton, VisionneuseDocument } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useState, type ReactNode } from 'react';
import css from './Documents.module.css';

type Problem = 'scanning' | 'browser' | 'unreadable';
const PROBLEMS: Record<Problem, { title: string; text: string; retry?: true }> = {
  scanning: { title: 'Aperçu disponible après l’analyse', text: 'L’antivirus analyse encore ce fichier.', retry: true },
  browser: { title: 'Aperçu indisponible', text: 'Ce navigateur ne dessine pas les aperçus : téléchargez le document.' },
  unreadable: { title: 'L’aperçu n’a pas pu être affiché', text: 'Le fichier est peut-être abîmé, ou la connexion a été coupée.', retry: true },
};
interface PreviewProps {
  item: Pick<DocumentItem, 'id' | 'name' | 'kind' | 'state' | 'auditedReading'>;
  wide: boolean;
  /** In a window, which gives it its height. */
  fill?: boolean;
  /** Where its file is read, when it is not the file of a document: a proof of sending, each reading noted. */
  path?: string;
}
type Shown = { kind: 'loading' } | { kind: 'ready'; file: Blob } | { kind: 'problem'; problem: Problem };

/**
 * The file itself in the detail (06/12/2026), in the document viewer (11/12/2026): a PDF or an image. Neither a Word file nor
 * a file still analysed or blocked by the antivirus is shown.
 */
export function DocumentPreview({ item, wide, fill, path }: PreviewProps) {
  if (item.kind === 'DOCX')
    return (
      <Message
        title="Aperçu indisponible"
        text={`Un fichier Word ne s’affiche pas ici : ${nativeHost() ? 'ouvrez-le avec Word' : 'téléchargez-le pour l’ouvrir'}.`}
      />
    );
  if (item.state === 'SCANNING') return <Message title="Aperçu disponible après l’analyse" text="L’antivirus analyse encore ce fichier." />;
  if (item.state === 'BLOCKED') return <Message title="Aperçu indisponible" text="L’antivirus a bloqué ce fichier : il ne s’ouvre pas." />;
  return <FilePreview key={item.id} item={item} wide={wide} fill={fill} path={path} />;
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className={css.viewer} data-message>
      <strong>{title}</strong>
      <span className={layout.hint}>{text}</span>
      {children}
    </div>
  );
}

function FilePreview({ item, wide, fill, path = `/documents/${encodeURIComponent(item.id)}/file` }: PreviewProps) {
  // Read without acting on its case, the file is noted in the audit as a download: it waits to be asked for.
  const [asked, setAsked] = useState(!item.auditedReading);
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    const load = async () => {
      if (!document.createElement('canvas').getContext('2d')) return setShown({ kind: 'problem', problem: 'browser' });
      const { blob } = await download(path, undefined, { signal: stop.signal });
      if (!stop.signal.aborted) setShown({ kind: 'ready', file: blob });
    };
    load().catch((error: unknown) => {
      if (!stop.signal.aborted) setShown({ kind: 'problem', problem: error instanceof ApiError && error.status === 409 ? 'scanning' : 'unreadable' });
    });
    return () => stop.abort();
  }, [asked, attempt, path]);
  const retry = () => {
    setShown({ kind: 'loading' });
    setAttempt((value) => value + 1);
  };
  if (!asked)
    return (
      <Message
        title="Aperçu sur demande"
        text="Ce document n’est rattaché à aucun de vos dossiers : l’ouverture de son aperçu est inscrite au journal d’audit, comme un téléchargement."
      >
        <Bouton variant="secondary" size="sm" icon="eye" label="Afficher l’aperçu" onPress={() => setAsked(true)} />
      </Message>
    );
  if (shown.kind === 'problem') {
    const problem = PROBLEMS[shown.problem];
    return (
      <Message title={problem.title} text={problem.text}>
        {problem.retry && <Bouton variant="secondary" size="sm" label="Réessayer" onPress={retry} />}
      </Message>
    );
  }
  return (
    <div className={css.viewer} data-wide={wide || undefined} data-fill={fill || undefined}>
      {shown.kind === 'loading' ? (
        <span role="status" className={layout.hint}>
          Chargement de l’aperçu…
        </span>
      ) : (
        <VisionneuseDocument
          fill={fill}
          file={shown.file}
          kind={item.kind === 'PDF' ? 'PDF' : 'IMAGE'}
          name={item.name}
          onError={() => setShown({ kind: 'problem', problem: 'unreadable' })}
        />
      )}
    </div>
  );
}
