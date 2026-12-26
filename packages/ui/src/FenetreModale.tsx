import type { ReactNode } from 'react';
import { Bouton } from './Bouton';
import { CadreFenetre } from './CadreFenetre';
import { Icone } from './Icone';
import type { IconName } from './icons';
import { TexteIdentifiants } from './Identifiant';
import { DialogHeader, DialogTitle } from './shadcn/dialog';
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
  return (
    <CadreFenetre overlayClass={css.overlay} className={css.dialog} size={size} onEscape={onClose} onOutside={onClose}>
      <DialogHeader className={css.head}>
        {icon && (
          <span className={css.icon}>
            <Icone icon={icon} size={20} />
          </span>
        )}
        <div className={css.text}>
          <DialogTitle className={css.title}>
            <TexteIdentifiants text={title} />
          </DialogTitle>
          {description && <p className={css.description}>{typeof description === 'string' ? <TexteIdentifiants text={description} /> : description}</p>}
        </div>
        <Bouton variant="ghost" size="sm" icon="x" label="Fermer" iconOnly onPress={onClose} />
      </DialogHeader>
      <div className={css.body}>{children}</div>
    </CadreFenetre>
  );
}
