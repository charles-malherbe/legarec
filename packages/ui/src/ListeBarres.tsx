import { BarsList } from '@mantine/charts';
import '@mantine/charts/styles.layer.css';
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
 * Named values as bars (Mantine BarsList), each value written at the end of its line (13/12/2026). The bar is drawn
 * under the name, at its exact length: the name keeps the whole line, wraps rather than ends with « … », and is never
 * hidden by the value, which goes under it when the line is narrow.
 */
export function ListeBarres({ data, label, valueFormatter = (value) => value.toLocaleString('fr-FR') }: ListeBarresProps) {
  const max = Math.max(0, ...data.map((item) => item.value));
  return (
    <BarsList
      role="img"
      aria-label={`${label} : ${data.map((item) => `${item.name} ${valueFormatter(item.value)}`).join(', ')}`}
      data={data}
      valueFormatter={valueFormatter}
      barTextColor="var(--text)"
      getBarProps={(item) => ({
        style: {
          width: '100%',
          backgroundColor: 'transparent',
          padding: undefined,
          '--liste-barres-taille': `${max > 0 ? (item.value / max) * 100 : 0}%`,
        } as CSSProperties,
      })}
      classNames={{ root: css.liste, bar: css.ligne, barLabel: css.barre, barValue: css.valeur }}
    />
  );
}
