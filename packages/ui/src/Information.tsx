import { useState, type ReactNode } from 'react';
import { FenetreModale } from './FenetreModale';
import { Button } from './shadcn/button';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import css from './Information.module.css';

/** What only some need to read, behind an « i » beside a title (26/12/2026): a sentence or paragraphs, in a window over the
 * page. What must be read before acting (an alert, a legal notice, the format of a file) stays on the page. */
export function Information({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        variant="bare"

        className={css.button}
        aria-haspopup="dialog"
        aria-label={`Informations : ${title}`}
        title="Informations"
        onClick={() => setOpen(true)}
      >
        <Icone icon="info" size={18} />
      </Button>
      <FenetreModale open={open} size="compact" icon="info" title={title} onClose={() => setOpen(false)}>
        <div className={css.text}>
          {typeof children === 'string' ? (
            <p>
              <TexteIdentifiants text={children} />
            </p>
          ) : (
            children
          )}
        </div>
      </FenetreModale>
    </>
  );
}

/** Two short lines: a consequence said in a sentence (« aucun courrier réel ne part ») always stays on the page. */
const SHOWN = 120;

/** A text written elsewhere (the catalogue of the settings): on the page when it is short, otherwise behind the « i ». */
export const explained = (text?: string): { description?: string; info?: string } => ((text?.length ?? 0) > SHOWN ? { info: text } : { description: text });
