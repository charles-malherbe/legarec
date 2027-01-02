import { useEffect, useRef, useState } from 'react';
import css from './PageA4.module.css';

/** An A4 sheet at 96 dpi: 210 × 297 mm. */
const WIDTH = 794;
const HEIGHT = 1123;

export interface PageA4Props {
  /** Names the frame for assistive technologies. */
  title: string;
  /** The page, rendered in a frame without any right (no script, form or navigation). */
  srcDoc: string;
}

/**
 * A letter, an invoice, a quote or a contract always as an A4 page (18/12/2026): the page is laid out at its real width,
 * then scaled down to the room available, so that a narrow screen shows the same page, smaller, never reflowed. White in
 * both modes, before its page is drawn too (`data-feuille`, 02/01/2027).
 */
export function PageA4({ title, srcDoc }: PageA4Props) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const element = box.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => setScale(Math.min(1, (entry?.contentRect.width ?? WIDTH) / WIDTH)));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={box} className={css.box}>
      <div data-feuille className={css.sheet} style={{ height: HEIGHT * scale }}>
        <iframe title={title} sandbox="" className={css.frame} width={WIDTH} height={HEIGHT} style={{ transform: `scale(${scale})` }} srcDoc={srcDoc} />
      </div>
    </div>
  );
}
