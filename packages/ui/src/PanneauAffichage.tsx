import { useEffect, useId, useRef, useState } from 'react';
import type { Affichage } from './affichage';
import css from './PanneauAffichage.module.css';
import { ReglagesAffichage } from './ReglagesAffichage';

export interface PanneauAffichageProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
  /** Class of the « Aa » button, given by the bar that holds it (Topbar, public screens). */
  buttonClassName?: string;
  /** Where the panel opens from the button. */
  align?: 'start' | 'end';
}

/**
 * « Aa » opens the panel « Affichage » (DECISIONS.md, 28/11/2026, point 2 of the plan): a dialog that does not block the
 * page, so that each choice is seen at once. Entirely usable with the keyboard: the focus goes to « Mode malvoyant »,
 * Échap or « Fermer » closes, and the focus comes back to « Aa ».
 */
export function PanneauAffichage({ value, onChange, buttonClassName, align = 'end' }: PanneauAffichageProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const root = useRef<HTMLSpanElement>(null);
  const id = useId();
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('[role="switch"]')?.focus();
    const outside = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    // Échap closes it wherever the focus is: « Réinitialiser », once done, is disabled and lets the focus go.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  return (
    <span ref={root} className={css.anchor}>
      <button
        ref={button}
        type="button"
        className={buttonClassName}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-haspopup="dialog"
        aria-label="Affichage"
        title="Affichage : taille du texte, contraste, mode malvoyant"
        data-lowvision={value.display.lowVision || undefined}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <span aria-hidden className={css.aa}>
          Aa
        </span>
        <span data-icon-label>Affichage</span>
      </button>
      {open && (
        <div ref={panel} id={id} role="dialog" aria-label="Affichage" className={css.panel} data-align={align}>
          <div className={css.head}>
            <h2 className={css.title}>Affichage</h2>
            <button type="button" className={css.close} onClick={() => close()}>
              Fermer
            </button>
          </div>
          <ReglagesAffichage value={value} onChange={onChange} />
        </div>
      )}
    </span>
  );
}
