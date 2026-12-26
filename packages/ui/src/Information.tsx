import { useState, type ReactNode } from 'react';
import { FenetreModale } from './FenetreModale';
import { Icone } from './Icone';
import css from './Information.module.css';

/** What only some need to read, behind an « i » beside a title (26/12/2026): paragraphs, in a window over the page. */
export function Information({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={css.button}
        aria-haspopup="dialog"
        aria-label={`Informations : ${title}`}
        title="Informations"
        onClick={() => setOpen(true)}
      >
        <Icone icon="info" size={18} />
      </button>
      <FenetreModale open={open} size="compact" title={title} onClose={() => setOpen(false)}>
        <div className={css.text}>{children}</div>
      </FenetreModale>
    </>
  );
}
