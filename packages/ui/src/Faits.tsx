import type { ReactNode } from 'react';
import css from './Faits.module.css';

export type Fait = readonly [label: string, value: ReactNode];
export interface FaitsProps {
  /** What is known, a label and its value; an empty line is left out. */
  items: readonly (Fait | false | null | undefined)[];
  label?: string;
}
/** Labels and values one under the other, a thin rule between them, as in the cards of shadcn/ui (26/12/2026). */
export function Faits({ items, label }: FaitsProps) {
  return (
    <dl className={css.root} aria-label={label}>
      {items
        .filter((item): item is Fait => !!item)
        .map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
    </dl>
  );
}
