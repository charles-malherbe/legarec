import { Portal } from 'radix-ui';
import { PiegeFocus } from './hooks';
import { useEffect, useId, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Bouton } from './Bouton';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import css from './FenetreModale.module.css';

export interface FenetreModaleProps {
  open: boolean;
  title: string;
  /** Beside the title, in its circle as in a confirmation: what kind of window this is. */
  icon?: IconName;
  /** A line under the title (the example used by a preview). */
  description?: ReactNode;
  /** `page`: wide enough for an A4 page (documents, e-mails); `form`: a choice or a short form; `compact`: a short content (an SMS). */
  size?: 'page' | 'form' | 'compact';
  onClose: () => void;
  children: ReactNode;
}

/** A window over the page that shows something without leaving it (the preview of a template, 18/12/2026). */
export function FenetreModale({ open, ...props }: FenetreModaleProps) {
  return open ? <FenetreModaleBody {...props} /> : null;
}

function FenetreModaleBody({ title, icon, description, size = 'page', onClose, children }: Omit<FenetreModaleProps, 'open'>) {
  const titleId = useId();
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => void setTimeout(() => opener?.focus?.(), 0), [opener]);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  };
  return (
    <Portal.Root>
      <div
        className={css.overlay}
        data-modal-open="true"
        role="presentation"
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) onClose();
        }}
      >
        <PiegeFocus>
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} className={css.dialog} data-size={size} onKeyDown={onKeyDown}>
            <div className={css.head}>
              {icon && (
                <span className={css.icon}>
                  <Icone icon={icon} size={20} />
                </span>
              )}
              <div className={css.text}>
                <h2 id={titleId} className={css.title}>
                  <TexteIdentifiants text={title} />
                </h2>
                {description && <p className={css.description}>{typeof description === 'string' ? <TexteIdentifiants text={description} /> : description}</p>}
              </div>
              <Bouton variant="ghost" size="sm" icon="x" label="Fermer" iconOnly onPress={onClose} />
            </div>
            <div className={css.body}>{children}</div>
          </div>
        </PiegeFocus>
      </div>
    </Portal.Root>
  );
}
