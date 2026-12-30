import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import css from './CadreFenetre.module.css';
import { cn } from './cn';
import { PiegeFocus } from './hooks';
import { Dialog, DialogContent, DialogOverlay, DialogPortal, DialogTitle } from './shadcn/dialog';

export interface CadreFenetreProps {
  /** `alertdialog`: a question that waits for its answer. */
  role?: 'dialog' | 'alertdialog';
  /** The name of the window when no `DialogTitle` shows it. */
  label?: string;
  /** Its text is a `DialogDescription`, read with its title. */
  described?: boolean;
  overlayClass?: string;
  className?: string;
  size?: string;
  wide?: boolean;
  busy?: boolean;
  /** Escape. Without it, the window only closes by its own buttons. */
  onEscape?: () => void;
  /** A click beside the window. */
  onOutside?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
  children: ReactNode;
}

/**
 * The frame of every window (26/12/2026): the dialog of shadcn/ui, its veil and the keyboard kept inside. The focus goes
 * back where it was once the window is closed, even when nothing opened it but the page itself.
 */
export function CadreFenetre({ role = 'dialog', label, described, busy, onEscape, onOutside, children, ...props }: CadreFenetreProps) {
  const [opener] = useState(() => document.activeElement as HTMLElement | null);
  useEffect(() => () => void setTimeout(() => opener?.focus?.(), 0), [opener]);
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onEscape?.();
    } else props.onKeyDown?.(event);
  };
  return (
    <Dialog open>
      <DialogPortal>
        <DialogOverlay
          className={cn(css.voile, props.overlayClass)}
          data-modal-open="true"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onOutside?.();
          }}
        >
          <PiegeFocus>
            <DialogContent
              role={role}
              className={props.className}
              data-size={props.size}
              data-wide={props.wide || undefined}
              aria-busy={busy}
              tabIndex={-1}
              {...(described ? {} : { 'aria-describedby': undefined })}
              onKeyDown={onKeyDown}
              // Escape first belongs to what is open in the window (a calendar, a list), then to the window: `onKeyDown`.
              onEscapeKeyDown={(event) => event.preventDefault()}
              onInteractOutside={(event) => event.preventDefault()}
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              {label && <DialogTitle className="sr-only">{label}</DialogTitle>}
              {children}
            </DialogContent>
          </PiegeFocus>
        </DialogOverlay>
      </DialogPortal>
    </Dialog>
  );
}
