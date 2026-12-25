import { useId, useState, type ReactNode } from 'react';
import css from './Avis.module.css';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import tones from './tones.module.css';

export interface AvisProps {
  tone?: 'info' | 'warning';
  title: string;
  text?: string;
  actionLabel: string;
  /** Leads to another page; else the button opens `children` under the line. */
  actionHref?: string;
  children?: ReactNode;
}

/** A notice on one line (25/12/2026): what waits, and the button that opens it, so that the page stays in sight under it. */
export function Avis({ tone = 'warning', title, text, actionLabel, actionHref, children }: AvisProps) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <section aria-label={title} className={`${tones.tone} ${css.root}`} data-tone={tone}>
      <div className={css.line}>
        <Icone icon={tone === 'info' ? 'info' : 'alert'} size={18} />
        <strong className={css.title}>{title}</strong>
        {text && (
          <span className={css.text}>
            <TexteIdentifiants text={text} />
          </span>
        )}
        <span className={css.action}>
          {children ? (
            <Bouton variant="secondary" size="sm" label={open ? 'Masquer' : actionLabel} expanded={open} controls={id} onPress={() => setOpen(!open)} />
          ) : (
            <Bouton variant="secondary" size="sm" label={actionLabel} href={actionHref} />
          )}
        </span>
      </div>
      {children && (
        <div id={id} className={css.body} hidden={!open}>
          {children}
        </div>
      )}
    </section>
  );
}
