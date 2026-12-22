import { Suspense, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react';
import { Chiffre } from './Chiffre';
import css from './HistogrammeGroupe.module.css';
import { lazyPart } from './lazyPart';

// The bars are only loaded with it: their library is heavy.
const BarresGroupees = lazyPart(() => import('./BarresGroupees'), 'BarresGroupees');

export interface HistogrammeGroupeProps {
  /** A period each, in order: its label, and its value of each series, in the order of `series`. */
  data: { label: string; values: number[] }[];
  /**
   * The series, in the order of their bars and of their figures, each with the colour of a token (`var(--data-1)`…).
   * From two, a legend names them and a mark of their colour goes before each figure.
   */
  series: { name: string; color: string }[];
  /** How a value is written under its bar. */
  valueFormatter: (value: number) => string;
  /** How a value is said to screen readers. @default valueFormatter */
  describeValue?: (value: number) => string;
  /** How a period is said to screen readers (« 8 » written, « 8 h » said). @default its label */
  describePeriod?: (label: string) => string;
  /** What is said of the chart to screen readers, before each period. */
  label: string;
  /** Height of the bars in rem, which follows the size of the text. @default 10 */
  height?: number;
}

/**
 * Values by period as bars side by side (Mantine BarChart), each period and its figures written in the page, at the size
 * of the text (13/12/2026): under its bars, or, when a column would be narrower than its widest text, on a line of its
 * own, the period before its bars and its figures after them. The width is measured on the page, as the number of
 * periods, the length of their figures, the size and the spacing of the text change: twelve months need more room than
 * three. The figures never overlap.
 */
export function HistogrammeGroupe({
  data,
  series,
  valueFormatter,
  describeValue = valueFormatter,
  describePeriod = (period) => period,
  label,
  height = 10,
}: HistogrammeGroupeProps) {
  const grille = useRef<HTMLDivElement>(null);
  const lignes = useLignes(grille, data.length);
  const several = series.length > 1;
  const said = data.map(
    (item) =>
      `${describePeriod(item.label)} ${series.map((serie, rank) => `${several ? `${serie.name} ` : ''}${describeValue(item.values[rank] ?? 0)}`).join(' et ')}`,
  );
  return (
    <div role="img" aria-label={`${label} : ${said.join(', ')}`} className={css.histogramme} data-lignes={lignes || undefined}>
      {several && (
        <p className={css.legende}>
          {series.map((serie) => (
            <span key={serie.name} className={css.cle}>
              <span className={css.pastille} style={{ background: serie.color }} />
              {serie.name}
            </span>
          ))}
        </p>
      )}
      <div
        ref={grille}
        className={css.grille}
        style={
          {
            '--groupe-periodes': Math.max(1, data.length),
            '--groupe-series': Math.max(1, series.length),
            '--groupe-hauteur': `${height}rem`,
          } as CSSProperties
        }
      >
        {/* Sized by the grid: the bars stand above, or beside, the periods written in the page. */}
        <div className={css.barres}>
          <Suspense fallback={null}>
            <BarresGroupees data={data} series={series} rows={lignes} />
          </Suspense>
        </div>
        {data.map((item, index) => (
          <span key={item.label} className={css.periode} style={{ '--groupe-rang': index + 1 } as CSSProperties}>
            <span className={css.nom}>
              <span data-mesure>{item.label}</span>
            </span>
            <span className={css.valeurs}>
              {series.map((serie, rank) => (
                <span key={serie.name} className={css.valeur} data-mesure>
                  {several && <span className={css.pastille} style={{ background: serie.color }} />}
                  <Chiffre value={valueFormatter(item.values[rank] ?? 0)} />
                </span>
              ))}
            </span>
          </span>
        ))}
      </div>
    </div>
  );
}

/**
 * Lines rather than columns when a column would be narrower than the widest text of the chart and a little air. The
 * texts keep their width whatever the layout (one line each), so the measure gives the same answer in both: the chart
 * never swings between them. Measured again when the chart or a text changes size (text size, spacing, data).
 */
function useLignes(grille: RefObject<HTMLDivElement | null>, periods: number): boolean {
  const [lignes, setLignes] = useState(false);
  useLayoutEffect(() => {
    const box = grille.current;
    if (!box) return undefined;
    const texts = [...box.querySelectorAll<HTMLElement>('[data-mesure]')];
    const measure = () => {
      // Nothing laid out (a test without a page, a hidden part): the columns, as drawn first.
      if (box.clientWidth === 0) return;
      const widest = Math.max(0, ...texts.map((text) => text.getBoundingClientRect().width));
      const air = (parseFloat(getComputedStyle(box).fontSize) || 12) * 0.4;
      setLignes(box.clientWidth < periods * (widest + air));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    for (const text of texts) observer.observe(text);
    return () => observer.disconnect();
  });
  return lignes;
}
