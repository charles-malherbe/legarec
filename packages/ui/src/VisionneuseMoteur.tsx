import { nativeHost } from '@legarec/platform';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { EventBus, PDFFindController, PDFViewer } from 'pdfjs-dist/web/pdf_viewer.mjs';
import 'pdfjs-dist/web/pdf_viewer.css';
// The « legacy » build: the other one calls functions that only the newest browsers have.
import worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Bouton } from './Bouton';
import { Button } from './shadcn/button';
import { Champ } from './Champ';
import { clearPrint, printImage, printPdf } from './impression';
import './impression.css';
import css from './VisionneuseDocument.module.css';

/** Nothing else is fetched: no WebAssembly, font, CMap or colour profile from an address (the policy of the site refuses them). */
const CLOSED = { useWasm: false, useWorkerFetch: false, enableXfa: false, isEvalSupported: false };
const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** The texts pdf.js would fetch from its own files: none are needed, the buttons are ours. */
const QUIET_L10N = {
  getLanguage: () => 'fr',
  getDirection: () => 'ltr',
  get: async (_ids: unknown, _args?: unknown, fallback?: string) => fallback ?? '',
  translate: async () => undefined,
  translateOnce: async () => undefined,
  pause: () => undefined,
  resume: () => undefined,
  destroy: async () => undefined,
};

/** pdf.js and its viewer, loaded with the first document: the viewer reads the library from `globalThis`. */
async function loadPdf() {
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs');
  lib.GlobalWorkerOptions.workerSrc = worker;
  (globalThis as { pdfjsLib?: unknown }).pdfjsLib = lib;
  const viewer = await import('pdfjs-dist/web/pdf_viewer.mjs');
  return { lib, viewer };
}

export interface VisionneuseMoteurProps {
  bytes?: Uint8Array;
  url?: string;
  name: string;
  onError?: () => void;
}

/**
 * The engine of `VisionneuseDocument` (19/12/2026: the viewer of pdf.js and a toolbar of our own, in place of
 * mantine-doc-viewer): the pages one under the other with their text, « Page n sur N », zoom, « Tourner », the search in
 * the document and full screen; an image with its zoom and its turn. A protected PDF asks for its password.
 */
export default function VisionneuseMoteur(props: VisionneuseMoteurProps) {
  return props.url ? <Image {...props} url={props.url} /> : <Pdf {...props} />;
}

function Toolbar({ children, root }: { children?: React.ReactNode; root: React.RefObject<HTMLDivElement | null> }) {
  const [full, setFull] = useState(false);
  useEffect(() => {
    const change = () => setFull(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, [root]);
  return (
    <div role="toolbar" aria-label="Barre d’outils du document" className={css.toolbar}>
      {children}
      {document.fullscreenEnabled && (
        <Bouton
          variant="ghost"
          size="sm"
          iconOnly
          icon={full ? 'minimize' : 'maximize'}
          label={full ? 'Quitter le plein écran' : 'Plein écran'}
          onPress={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())}
        />
      )}
    </div>
  );
}

/** « Imprimer », in the desktop application only: its print window is that of the system. Ctrl + P, ⌘ P on a Mac. */
function Print({ run }: { run: (print: () => Promise<void>) => Promise<void> }) {
  const print = nativeHost()?.print;
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const start = useRef(() => undefined as void);
  useEffect(() => {
    start.current = () => {
      if (!print || state === 'busy') return;
      setState('busy');
      run(print).then(
        () => setState('idle'),
        () => setState('failed'),
      );
    };
  });
  useEffect(() => {
    if (!print) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'p') return;
      event.preventDefault();
      start.current();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      clearPrint();
    };
  }, [print]);
  if (!print) return null;
  return (
    <>
      <Bouton variant="ghost" size="sm" iconOnly icon="print" label="Imprimer" loading={state === 'busy'} onPress={() => start.current()} />
      {state === 'failed' && (
        <span role="alert" className={css.found}>
          L’impression n’a pas pu être préparée. Réessayez.
        </span>
      )}
    </>
  );
}

function Zoom({ scale, onScale, onFit }: { scale: number; onScale: (scale: number) => void; onFit?: (mode: 'page-width' | 'page-fit') => void }) {
  const smaller = [...ZOOMS].reverse().find((zoom) => zoom < scale - 0.01);
  const larger = ZOOMS.find((zoom) => zoom > scale + 0.01);
  return (
    <span className={css.group}>
      <Bouton variant="ghost" size="sm" iconOnly icon="search-minus" label="Réduire" disabled={!smaller} onPress={() => smaller && onScale(smaller)} />
      <Button
        variant="bare"
        className={css.percent}
        title="Revenir à 100 %"
        aria-label={`Zoom ${Math.round(scale * 100)} %, revenir à 100 %`}
        onClick={() => onScale(1)}
      >
        {Math.round(scale * 100)} %
      </Button>
      <Bouton variant="ghost" size="sm" iconOnly icon="search-plus" label="Agrandir" disabled={!larger} onPress={() => larger && onScale(larger)} />
      {onFit && (
        <span className={css.extra}>
          <Bouton variant="ghost" size="sm" iconOnly icon="fit-width" label="Toute la largeur" onPress={() => onFit('page-width')} />
          <Bouton variant="ghost" size="sm" iconOnly icon="fit-page" label="Page entière" onPress={() => onFit('page-fit')} />
        </span>
      )}
    </span>
  );
}

function Image({ url, name, onError }: VisionneuseMoteurProps & { url: string }) {
  const root = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [turn, setTurn] = useState(0);
  return (
    <div ref={root} className={css.viewer}>
      <Toolbar root={root}>
        <Zoom scale={scale} onScale={setScale} />
        <Bouton variant="ghost" size="sm" iconOnly icon="rotate" label="Tourner" onPress={() => setTurn((now) => (now + 90) % 360)} />
        <Print run={(print) => printImage(url, print)} />
      </Toolbar>
      <div className={css.pages} role="document" aria-label={name}>
        <img src={url} alt={name} className={css.image} style={{ transform: `rotate(${turn}deg) scale(${scale})` }} onError={onError} />
      </div>
    </div>
  );
}

interface Found {
  current: number;
  total: number;
}

function Pdf({ bytes, name, onError }: VisionneuseMoteurProps) {
  const root = useRef<HTMLDivElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const tools = useRef<{ viewer: PDFViewer; bus: EventBus; find: PDFFindController; doc: PDFDocumentProxy } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'password' | 'wrong'>('loading');
  const answer = useRef<((password: string) => void) | null>(null);
  const [password, setPassword] = useState('');
  const [page, setPage] = useState({ number: 1, count: 0 });
  const [scale, setScale] = useState(1);
  const [search, setSearch] = useState<{ open: boolean; query: string; found: Found | null }>({ open: false, query: '', found: null });
  const searchId = useId();

  useEffect(() => {
    let gone = false;
    let task: { destroy: () => Promise<void> } | null = null;
    void (async () => {
      try {
        const { lib, viewer: web } = await loadPdf();
        if (gone || !container.current || !inner.current) return;
        const bus = new web.EventBus();
        const links = new web.PDFLinkService({ eventBus: bus });
        // A link of a file received from outside goes nowhere: only the pages of the document itself.
        links.externalLinkEnabled = false;
        const find = new web.PDFFindController({ eventBus: bus, linkService: links });
        const viewer = new web.PDFViewer({
          container: container.current,
          viewer: inner.current,
          eventBus: bus,
          linkService: links,
          findController: find,
          l10n: QUIET_L10N as never,
          removePageBorders: false,
        });
        links.setViewer(viewer);
        bus.on('pagesinit', () => {
          viewer.currentScaleValue = 'page-width';
        });
        bus.on('pagechanging', ({ pageNumber }: { pageNumber: number }) => setPage((now) => ({ ...now, number: pageNumber })));
        bus.on('scalechanging', ({ scale: next }: { scale: number }) => setScale(next));
        bus.on('updatefindmatchescount', ({ matchesCount }: { matchesCount: Found }) => setSearch((now) => ({ ...now, found: matchesCount })));
        bus.on('updatefindcontrolstate', ({ matchesCount }: { matchesCount?: Found }) => setSearch((now) => ({ ...now, found: matchesCount ?? now.found })));
        const loading = lib.getDocument({ ...CLOSED, data: bytes?.slice() });
        task = loading;
        loading.onPassword = (give: (password: string) => void, reason: number) => {
          answer.current = give;
          setState(reason === lib.PasswordResponses.INCORRECT_PASSWORD ? 'wrong' : 'password');
        };
        const doc = await loading.promise;
        if (gone) return;
        viewer.setDocument(doc);
        links.setDocument(doc, null);
        tools.current = { viewer, bus, find, doc };
        setPage({ number: 1, count: doc.numPages });
        setState('ready');
      } catch {
        if (!gone) onError?.();
      }
    })();
    return () => {
      gone = true;
      tools.current = null;
      void task?.destroy();
    };
    // `onError` is a new function at each render of most screens: only new bytes are read again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bytes]);

  // The width of the page follows that of its box: first drawn while the box is still hidden, it had none; then the panes
  // of a window open and close beside it (27/12/2026). A zoom chosen by hand is kept.
  useEffect(() => {
    const box = container.current;
    if (state !== 'ready' || !box || typeof ResizeObserver === 'undefined') return;
    const watch = new ResizeObserver(() => {
      const shown = tools.current?.viewer;
      const fit = shown?.currentScaleValue;
      if (shown?.pagesCount && box.clientWidth && (fit === 'page-width' || fit === 'page-fit')) shown.currentScaleValue = fit;
    });
    watch.observe(box);
    return () => watch.disconnect();
  }, [state]);

  const viewer = () => tools.current?.viewer;
  const go = (number: number) => {
    const shown = viewer();
    if (shown) shown.currentPageNumber = Math.min(Math.max(number, 1), page.count);
  };
  const runFind = (type: '' | 'again', previous = false, query = search.query) =>
    tools.current?.bus.dispatch('find', {
      source: null,
      type,
      query,
      caseSensitive: false,
      entireWord: false,
      highlightAll: true,
      findPrevious: previous,
      matchDiacritics: false,
    });
  const unlock = (event: FormEvent) => {
    event.preventDefault();
    answer.current?.(password);
    setPassword('');
    setState('loading');
  };

  return (
    <div ref={root} className={css.viewer}>
      {state === 'ready' && (
        <Toolbar root={root}>
          <span className={css.group}>
            <Bouton
              variant="ghost"
              size="sm"
              iconOnly
              icon="chevron-left"
              label="Page précédente du document"
              disabled={page.number <= 1}
              onPress={() => go(page.number - 1)}
            />
            <span className={css.page}>{`Page ${page.number} sur ${page.count}`}</span>
            <Bouton
              variant="ghost"
              size="sm"
              iconOnly
              icon="chevron-right"
              label="Page suivante du document"
              disabled={page.number >= page.count}
              onPress={() => go(page.number + 1)}
            />
          </span>
          <Zoom
            scale={scale}
            onScale={(next) => {
              const shown = viewer();
              if (shown) shown.currentScale = next;
            }}
            onFit={(mode) => {
              const shown = viewer();
              if (shown) shown.currentScaleValue = mode;
            }}
          />
          <span className={css.extra}>
            <Bouton
              variant="ghost"
              size="sm"
              iconOnly
              icon="rotate"
              label="Tourner"
              onPress={() => {
                const shown = viewer();
                if (shown) shown.pagesRotation = (shown.pagesRotation + 90) % 360;
              }}
            />
          </span>
          <Bouton
            variant="ghost"
            size="sm"
            iconOnly
            icon="search"
            label="Rechercher dans le document"
            onPress={() => setSearch((now) => ({ ...now, open: !now.open }))}
          />
          <span className={css.extra}>
            <Print run={(print) => (tools.current ? printPdf(tools.current.doc, print) : Promise.reject(new Error('closed')))} />
          </span>
        </Toolbar>
      )}
      {state === 'ready' && search.open && (
        <form
          role="search"
          className={css.search}
          onSubmit={(event) => {
            event.preventDefault();
            runFind('again');
          }}
        >
          <Champ
            label="Rechercher dans le document"
            hideLabel
            fieldId={searchId}
            value={search.query}
            autoFocus
            onChange={(query) => {
              setSearch((now) => ({ ...now, query }));
              runFind('', false, query);
            }}
          />
          <span className={css.found} role="status">
            {search.query ? (search.found?.total ? `${search.found.current} sur ${search.found.total}` : 'Aucun résultat') : ''}
          </span>
          <Bouton
            variant="ghost"
            size="sm"
            iconOnly
            icon="chevron-up"
            label="Résultat précédent"
            disabled={!search.found?.total}
            onPress={() => runFind('again', true)}
          />
          <Bouton
            variant="ghost"
            size="sm"
            iconOnly
            icon="chevron-down"
            label="Résultat suivant"
            disabled={!search.found?.total}
            onPress={() => runFind('again')}
          />
          <Bouton variant="ghost" size="sm" iconOnly icon="x" label="Fermer la recherche" onPress={() => setSearch({ open: false, query: '', found: null })} />
        </form>
      )}
      {(state === 'password' || state === 'wrong') && (
        <form className={css.password} onSubmit={unlock}>
          <p>Ce PDF est protégé par un mot de passe</p>
          <Champ
            label="Mot de passe du fichier"
            type="password"
            value={password}
            onChange={setPassword}
            error={state === 'wrong' ? 'Mot de passe incorrect' : undefined}
            autoFocus
          />
          <Bouton type="submit" label="Ouvrir" />
        </form>
      )}
      {state === 'loading' && <p className={css.loading}>Chargement de l’aperçu…</p>}
      {/* pdf.js wants its container placed absolutely, the pages inside it. */}
      <div className={css.frame} hidden={state !== 'ready'}>
        <div ref={container} className={css.pages} role="document" aria-label={name} tabIndex={0}>
          <div ref={inner} className="pdfViewer" />
        </div>
      </div>
    </div>
  );
}
