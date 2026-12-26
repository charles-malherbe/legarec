import type { ReactNode } from 'react';
import css from './Chronologie.module.css';

export interface EtapeChronologie {
  id: string;
  title: ReactNode;
  /** One line under the title for each of them; the last one is the date. */
  lines?: ReactNode[];
  tone?: string;
  /** A numbered step (a scenario) rather than a dot. */
  number?: number;
  state?: string;
}
/** What happened, or what comes, one under the other along a line (26/12/2026). */
export function Chronologie({ items, label }: { items: EtapeChronologie[]; label?: string }) {
  return (
    <ol className={css.root} aria-label={label}>
      {items.map((item) => (
        <li key={item.id} data-numbered={item.number === undefined ? undefined : true}>
          <span aria-hidden className={item.number === undefined ? css.dot : css.step} data-tone={item.tone} data-state={item.state}>
            {item.number}
          </span>
          <span className={css.text}>
            <strong className={css.title}>{item.title}</strong>
            {item.lines?.filter(Boolean).map((line, index) => (
              <span key={index} className={css.line}>
                {line}
              </span>
            ))}
          </span>
        </li>
      ))}
    </ol>
  );
}
