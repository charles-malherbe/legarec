import { Suspense, useEffect, useState } from 'react';
import { EtatListe } from './EtatListe';
import css from './VisionneuseDocument.module.css';
import { lazyPart } from './lazyPart';

const Moteur = lazyPart(() => import('./VisionneuseMoteur'), 'default', { ask: true, heavy: true });

export interface VisionneuseDocumentProps {
  /** The file itself, already read from the API: nothing is fetched here, from anywhere. */
  file: Blob;
  kind: 'PDF' | 'IMAGE';
  /** Read by screen readers, and shown nowhere: the screen around it names the document. */
  name: string;
  /** Fills the box it is in, which gives the height (a window); otherwise a height of its own. */
  fill?: boolean;
  /** The file could not be drawn. */
  onError?: () => void;
}

/**
 * A PDF or an image, read on the spot (11/12/2026; the viewer of pdf.js since 19/12/2026): pages, search, zoom, turn and full screen.
 * « Télécharger » stays with the screen around it. Its code is loaded with the first document opened.
 */
export function VisionneuseDocument({ file, kind, name, fill, onError }: VisionneuseDocumentProps) {
  const [read, setRead] = useState<{ file: Blob; bytes?: Uint8Array; url?: string } | null>(null);
  useEffect(() => {
    let left = false;
    const load = kind === 'PDF' ? file.arrayBuffer().then((buffer) => ({ file, bytes: new Uint8Array(buffer) })) : dataUrl(file).then((url) => ({ file, url }));
    load.then(
      (value) => left || setRead(value),
      () => left || onError?.(),
    );
    return () => {
      left = true;
    };
    // `onError` is a new function at each render of most screens: only a new file is read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file, kind]);
  const waiting = <EtatListe kind="loading" compact />;
  if (read?.file !== file) return waiting;
  return (
    <div className={css.root} data-fill={fill || undefined}>
      <Suspense fallback={waiting}>
        <Moteur bytes={read.bytes} url={read.url} name={name} onError={onError} />
      </Suspense>
    </div>
  );
}

/** An address the security policy of the site accepts (`img-src data:`), never a blob one. */
const dataUrl = (file: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('unreadable'));
    reader.readAsDataURL(file);
  });
