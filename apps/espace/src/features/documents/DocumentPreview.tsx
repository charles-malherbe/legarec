import type { DocumentItem } from '@legarec/contracts';
import { ApiError, download } from '@legarec/platform';
import { Bouton } from '@legarec/ui';
import layout from '@legarec/ui/layout.module.css';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { OpenedPdf } from './pdfRender';
import css from './Documents.module.css';

type Problem = 'scanning' | 'protected' | 'browser' | 'unreadable';
const PROBLEMS: Record<Problem, { title: string; text: string; retry?: true }> = {
  scanning: { title: 'Aperçu disponible après l’analyse', text: 'L’antivirus analyse encore ce fichier.', retry: true },
  protected: { title: 'Aperçu indisponible', text: 'Ce PDF est protégé par un mot de passe : téléchargez-le pour l’ouvrir.' },
  browser: { title: 'Aperçu indisponible', text: 'Ce navigateur ne dessine pas les aperçus : téléchargez le document.' },
  unreadable: { title: 'L’aperçu n’a pas pu être affiché', text: 'Le fichier est peut-être abîmé, ou la connexion a été coupée.', retry: true },
};
interface PreviewProps {
  item: Pick<DocumentItem, 'id' | 'name' | 'kind' | 'state' | 'auditedReading'>;
  wide: boolean;
  /** Where its file is read, when it is not the file of a document: a proof of sending, each reading noted. */
  path?: string;
}
type Shown = { kind: 'loading' } | { kind: 'ready'; pages: number } | { kind: 'problem'; problem: Problem };

/**
 * The file itself in the detail (06/12/2026): the pages of a PDF one at a time, an image as it is. Neither a Word file nor
 * a file still analysed or blocked by the antivirus is shown.
 */
export function DocumentPreview({ item, wide, path }: PreviewProps) {
  if (item.kind === 'DOCX') return <Message title="Aperçu indisponible" text="Un fichier Word ne s’affiche pas ici : téléchargez-le pour l’ouvrir." />;
  if (item.state === 'SCANNING') return <Message title="Aperçu disponible après l’analyse" text="L’antivirus analyse encore ce fichier." />;
  if (item.state === 'BLOCKED') return <Message title="Aperçu indisponible" text="L’antivirus a bloqué ce fichier : il ne s’ouvre pas." />;
  return <FilePreview key={item.id} item={item} wide={wide} path={path} />;
}

function Message({ title, text, children }: { title: string; text: string; children?: ReactNode }) {
  return (
    <div className={css.viewer}>
      <strong>{title}</strong>
      <span className={layout.hint}>{text}</span>
      {children}
    </div>
  );
}

function FilePreview({ item, wide, path = `/documents/${encodeURIComponent(item.id)}/file` }: PreviewProps) {
  // Read without acting on its case, the file is noted in the audit as a download: it waits to be asked for.
  const [asked, setAsked] = useState(!item.auditedReading);
  const [attempt, setAttempt] = useState(0);
  const [shown, setShown] = useState<Shown>({ kind: 'loading' });
  const [page, setPage] = useState(1);
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const pdf = useRef<OpenedPdf | null>(null);
  useEffect(() => {
    if (!asked) return;
    const stop = new AbortController();
    let opened: OpenedPdf | null = null;
    const load = async () => {
      const target = canvas.current;
      if (!target || !document.createElement('canvas').getContext('2d')) return setShown({ kind: 'problem', problem: 'browser' });
      const { blob } = await download(path, undefined, { signal: stop.signal });
      if (item.kind !== 'PDF') {
        await drawImage(blob, target);
        if (!stop.signal.aborted) setShown({ kind: 'ready', pages: 1 });
        return;
      }
      const { openPdf } = await import('./pdfRender');
      opened = await openPdf(new Uint8Array(await blob.arrayBuffer()));
      // Left while it was opening: the clean-up came too early to close it.
      if (stop.signal.aborted) return opened.close();
      pdf.current = opened;
      setShown({ kind: 'ready', pages: opened.pages });
    };
    load().catch((error: unknown) => {
      if (!stop.signal.aborted) setShown({ kind: 'problem', problem: problemOf(error) });
    });
    return () => {
      stop.abort();
      opened?.close();
      pdf.current = null;
    };
  }, [asked, attempt, path, item.kind]);
  const ready = shown.kind === 'ready';
  useEffect(() => {
    const target = canvas.current;
    if (!ready || !target || !pdf.current) return;
    pdf.current.draw(page, target, widthOf(box.current)).catch(() => setShown({ kind: 'problem', problem: 'unreadable' }));
  }, [ready, page, wide]);
  // Each document has its own preview (`key`): a new try starts again from its first page.
  const retry = () => {
    setShown({ kind: 'loading' });
    setPage(1);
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
  const pages = shown.kind === 'ready' ? shown.pages : 1;
  const problem = shown.kind === 'problem' ? PROBLEMS[shown.problem] : null;
  return (
    <div ref={box} className={css.viewer}>
      {shown.kind === 'loading' && (
        <span role="status" className={layout.hint}>
          Chargement de l’aperçu…
        </span>
      )}
      {problem && (
        <>
          <strong>{problem.title}</strong>
          <span className={layout.hint}>{problem.text}</span>
          {problem.retry && <Bouton variant="secondary" size="sm" label="Réessayer" onPress={retry} />}
        </>
      )}
      <canvas
        ref={canvas}
        hidden={!ready}
        role="img"
        aria-label={pages > 1 ? `Aperçu de ${item.name}, page ${page} sur ${pages}` : `Aperçu de ${item.name}`}
        className={css.canvas}
      />
      {ready && pages > 1 && (
        <div className={css.pager}>
          <Bouton
            variant="ghost"
            size="sm"
            icon="chevron-left"
            iconOnly
            label="Page précédente du document"
            disabled={page <= 1}
            onPress={() => setPage((value) => value - 1)}
          />
          <span aria-live="polite">
            Page {page} sur {pages}
          </span>
          <Bouton
            variant="ghost"
            size="sm"
            icon="chevron-right"
            iconOnly
            label="Page suivante du document"
            disabled={page >= pages}
            onPress={() => setPage((value) => value + 1)}
          />
        </div>
      )}
    </div>
  );
}

/** The width a page is drawn across, in CSS pixels: the box, less its padding. */
const widthOf = (box: HTMLElement | null) => Math.min(PAGE_MAX, Math.max(200, (box?.clientWidth ?? 0) - 24));
/** Enlarged, a page stays at a size read at a glance. */
const PAGE_MAX = 900;

/** Why the file was not shown: still analysed (409), locked by a password, or unreadable. */
function problemOf(error: unknown): Problem {
  if (error instanceof ApiError && error.status === 409) return 'scanning';
  if (error instanceof Error && error.name === 'PasswordException') return 'protected';
  return 'unreadable';
}

/** An image, never enlarged beyond its own size: the box narrows it (`max-width`). */
async function drawImage(blob: Blob, canvas: HTMLCanvasElement) {
  const bitmap = await createImageBitmap(blob);
  try {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const scale = Math.min(1, PAGE_MAX / bitmap.width);
    canvas.width = Math.max(1, Math.round(bitmap.width * scale * ratio));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale * ratio));
    canvas.style.width = `${Math.round(bitmap.width * scale)}px`;
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
}
