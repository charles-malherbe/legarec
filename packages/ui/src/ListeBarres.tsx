import type { CSSProperties } from 'react';
import css from './ListeBarres.module.css';

export interface ListeBarresProps {
  /** A line each, in the order given: the name over its bar, the value written at the end. */
  data: { name: string; value: number }[];
  /** What is said of the list to screen readers, before each name and its value. */
  label: string;
  /** How a value is written (amount, count, share…). @default the number in fr-FR */
  valueFormatter?: (value: number) => string;
}

/**
 * Named values as bars (13/12/2026; our own lines since 19/12/2026, in place of the BarsList of Mantine), each value
 * written at the end of its line. The bar is drawn under the name, at its exact length: the name keeps the whole line,
 * wraps rather than ends with « … », and is never hidden by the value, which goes under it when the line is narrow.
 */
export function ListeBarres({ data, label, valueFormatter = (value) => value.toLocaleString('fr-FR') }: ListeBarresProps) {
  const max = Math.max(0, ...data.map((item) => item.value));
  return (
    <div role="img" aria-label={`${label} : ${data.map((item) => `${item.name} ${valueFormatter(item.value)}`).join(', ')}`} className={css.liste}>
      {data.map((item) => (
        <div key={item.name} className={css.ligne}>
          <span className={css.barre} style={{ width: '100%', '--liste-barres-taille': `${max > 0 ? (item.value / max) * 100 : 0}%` } as CSSProperties}>
            {item.name}
          </span>
          <span className={css.valeur}>{valueFormatter(item.value)}</span>
        </div>
      ))}
    </div>
  );
}
