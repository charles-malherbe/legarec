import { lazy, Suspense, type CSSProperties } from 'react';
import { Chiffre } from './Chiffre';
import css from './HistogrammeMensuel.module.css';

// The bars are only loaded with it: their library is heavy.
const BarresMensuelles = lazy(() => import('./BarresMensuelles').then((module) => ({ default: module.BarresMensuelles })));

export interface HistogrammeMensuelProps {
  /** A month each, the oldest first; the last, the current month, is drawn darker. */
  data: { label: string; amount: number }[];
  /** A goal, drawn as a gold dashed line and written under the chart; none when absent or 0. */
  target?: number;
  /** How an amount is written beside its bar and in the legend of the goal. */
  valueFormatter: (amount: number) => string;
  /** How an amount is said to screen readers. @default valueFormatter */
  describeValue?: (amount: number) => string;
  /** What is said of the chart to screen readers, before each month. */
  label: string;
}

/**
 * An amount a month as bars (Mantine BarChart), each month and its figure written in the page, at the size of the text
 * (13/12/2026): under its column, or, when the chart is narrow for its text, before and after its bar, the months
 * becoming lines. The figures go to the line rather than overlap.
 */
export function HistogrammeMensuel({ data, target, valueFormatter, describeValue = valueFormatter, label }: HistogrammeMensuelProps) {
  const goal = target && target > 0 ? target : undefined;
  return (
    <div
      role="img"
      aria-label={`${label} : ${data.map((item) => `${item.label} ${describeValue(item.amount)}`).join(', ')}${goal ? ` ; objectif ${describeValue(goal)}` : ''}`}
      className={css.histogramme}
    >
      <div className={css.grille} style={{ '--histogramme-mois': Math.max(1, data.length) } as CSSProperties}>
        {/* Both are drawn, the width of the chart shows one: its bars stand above or beside the months written in the page. */}
        <div className={css.colonnes}>
          <Suspense fallback={null}>
            <BarresMensuelles data={data} target={goal} />
          </Suspense>
        </div>
        <div className={css.lignes}>
          <Suspense fallback={null}>
            <BarresMensuelles data={data} target={goal} rows />
          </Suspense>
        </div>
        {data.map((item, index) => (
          <span
            key={item.label}
            className={css.mois}
            data-last={index === data.length - 1 || undefined}
            style={{ '--histogramme-rang': index + 1 } as CSSProperties}
          >
            <span className={css.month}>{item.label}</span>
            <span className={css.value}>
              <Chiffre value={valueFormatter(item.amount)} />
            </span>
          </span>
        ))}
      </div>
      {goal && (
        <p className={css.legend}>
          <span aria-hidden className={css.goal} />
          Objectif {valueFormatter(goal)}
        </p>
      )}
    </div>
  );
}
