import type { ReactNode } from 'react';
import css from './Legende.module.css';

export interface LegendeProps {
  /** A short heading, such as « Comment lire ces chiffres ». */
  title?: string;
  /** One line per notion: the term in bold, then what it means; `mark`, the term as the page draws it (a `Droit`…). */
  items: { term: string; text: ReactNode; mark?: ReactNode }[];
  /** A closing sentence under the list. */
  note?: ReactNode;
}

/**
 * The explanation under a card (13/12/2026): rather than one paragraph of sentences joined by colons, one line per
 * notion, easy to scan, and the same look everywhere.
 */
export function Legende({ title, items, note }: LegendeProps) {
  return (
    <div className={css.root}>
      {title && <p className={css.title}>{title}</p>}
      <dl className={css.list}>
        {items.map((item) => (
          <div key={item.term} className={css.row}>
            <dt>{item.mark ?? item.term}</dt>
            <dd>{item.text}</dd>
          </div>
        ))}
      </dl>
      {note && <p className={css.note}>{note}</p>}
    </div>
  );
}
