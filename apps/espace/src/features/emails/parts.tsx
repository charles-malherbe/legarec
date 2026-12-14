import layout from '@legarec/ui/layout.module.css';
import { Fragment, type ReactNode } from 'react';
import css from './Emails.module.css';

/** An address that breaks after its @ and before its dots, never in the middle of a word (long addresses, narrow screens). */
export function Address({ value }: { value: string }) {
  return (
    <>
      {value.split(/(?<=@)|(?=\.)/u).map((part, index) => (
        <Fragment key={index}>
          {index > 0 && <wbr />}
          {part}
        </Fragment>
      ))}
    </>
  );
}

/** The folder shown and what it holds, above its list. */
export function ListHead({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className={css.listHead}>
      <h2 className={css.listTitle}>{title}</h2>
      <span className={layout.hint}>{children}</span>
    </div>
  );
}
