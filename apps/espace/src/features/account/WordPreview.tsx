import { settingsSection } from '@legarec/contracts';
import { EtatListe } from '@legarec/ui';
import { renderAsync } from 'docx-preview';
import { strFromU8, unzipSync } from 'fflate';
import { useEffect, useRef, useState } from 'react';
import { api } from '../../app/api';
import { firmOf, wordFile } from './word';
import css from './WordPreview.module.css';

/** An A4 sheet at 96 dpi. */
const SHEET = 794;

/** Each page is white paper, apart from the next one; its colours are those of `data-feuille`, the same in both modes. */
const PAPER = `
section.docx { background: var(--surface); box-shadow: var(--shadow-md); outline: 1px solid var(--border); }
section.docx + section.docx { margin-top: var(--sp-5); }
`;

/**
 * The fonts the file carries, given to the browser as bytes: the content policy refuses a font written in a style. Word hides
 * the first 32 bytes of each behind its key (ECMA-376, 17.8.1). Roboto is already the font of the espace.
 */
async function loadFonts(bytes: Uint8Array): Promise<void> {
  if (typeof FontFace === 'undefined') return;
  const parts = unzipSync(bytes, { filter: ({ name }) => /^word\/(?:fonts\/|fontTable\.xml$|_rels\/fontTable)/u.test(name) });
  const read = (name: string) => new DOMParser().parseFromString(strFromU8(parts[name] ?? new Uint8Array()), 'text/xml');
  const targets = new Map(
    [...read('word/_rels/fontTable.xml.rels').querySelectorAll('Relationship')].map((rel) => [rel.getAttribute('Id'), rel.getAttribute('Target')]),
  );
  const faces = [...read('word/fontTable.xml').getElementsByTagName('w:font')].flatMap((font) => {
    const family = font.getAttribute('w:name') ?? '';
    if (!family.startsWith('Poppins')) return [];
    return [...font.children].flatMap((entry) => {
      const weight = { 'w:embedRegular': '400', 'w:embedBold': '700' }[entry.tagName];
      const hidden = parts[`word/${targets.get(entry.getAttribute('r:id')) ?? ''}`];
      const key = (entry.getAttribute('w:fontKey') ?? '').replace(/[^0-9A-F]/giu, '');
      if (!weight || !hidden || key.length !== 32) return [];
      if ([...document.fonts].some((face) => face.family.replace(/"/gu, '') === family && face.weight === weight)) return [];
      const mask = Uint8Array.from(key.match(/../gu)!.reverse(), (pair) => parseInt(pair, 16));
      return [
        new FontFace(
          family,
          Uint8Array.from(hidden, (byte, at) => (at < 32 ? byte ^ mask[at % 16]! : byte)),
          { weight },
        ),
      ];
    });
  });
  for (const face of await Promise.all(faces.map((face) => face.load()))) document.fonts.add(face);
}

/** The Word file itself, page by page, in read only: apart from the styles of the espace, smaller on a narrow screen. */
export default function WordPreview({ id, name }: { id: string; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const host = box.current;
    if (!host) return;
    let stopped = false;
    const root = host.shadowRoot ?? host.attachShadow({ mode: 'open' });
    root.replaceChildren();
    const sheet = document.createElement('div');
    const show = async () => {
      const bytes = await wordFile(id, firmOf(await api(settingsSection, '/settings/firm/cabinet')));
      // Without its own fonts the page still reads.
      await loadFonts(bytes).catch(() => undefined);
      const styles = document.createElement('div');
      await renderAsync(bytes, sheet, styles, { inWrapper: false, ignoreFonts: true, useBase64URL: true });
      if (stopped) return;
      const paper = document.createElement('style');
      paper.textContent = PAPER;
      root.replaceChildren(styles, paper, sheet);
      setState('ready');
    };
    setState('loading');
    show().catch(() => {
      if (!stopped) setState('error');
    });
    const observer =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(([entry]) => {
            sheet.style.zoom = String(Math.min(1, (entry?.contentRect.width || SHEET) / SHEET));
          });
    observer?.observe(host);
    return () => {
      stopped = true;
      observer?.disconnect();
    };
  }, [id, attempt]);
  return (
    <>
      {state !== 'ready' && <EtatListe kind={state} onAction={() => setAttempt((count) => count + 1)} />}
      <div className={state === 'ready' ? css.ground : undefined}>
        <div ref={box} data-feuille role="region" aria-label={`${name}, en lecture seule`} className={css.pages} />
      </div>
    </>
  );
}
