import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { Affichage } from './affichage';
import css from './PanneauAffichage.module.css';
import { ReglagesAffichage } from './ReglagesAffichage';

export interface PanneauAffichageProps {
  value: Affichage;
  onChange: (next: Affichage) => void;
  /** Class of the « Aa » button, given by the bar that holds it (Topbar, public screens). */
  buttonClassName?: string;
  /** Kept for the bars that pass it: the pop-up is centred whatever the place of « Aa ». */
  align?: 'start' | 'end';
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * « Aa » opens the panel « Affichage » (DECISIONS.md, 28/11/2026, point 2 of the plan) as a pop-up in the middle of the
 * window (05/12/2026), over a light veil: each choice is still seen at once on the page behind. Entirely usable with the keyboard: the focus goes to « Mode malvoyant »,
 * Échap or « Fermer » closes, and the focus comes back to « Aa ».
 *
 * The panel is drawn at the level of the page (portal), above the bars: inside the top bar, the brand bar of the shell
 * covered its title and « Fermer » on a phone. The keyboard order stays the one of the page: Tab after the last setting
 * goes on after « Aa », Maj+Tab before « Mode malvoyant » comes back to « Aa ».
 */
export function PanneauAffichage({ value, onChange, buttonClassName }: PanneauAffichageProps) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>('[role="switch"]')?.focus();
    const outside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!button.current?.contains(target) && !panel.current?.contains(target)) setOpen(false);
    };
    // Échap closes it wherever the focus is: « Réinitialiser », once done, is disabled and lets the focus go.
    const escape = (event: globalThis.KeyboardEvent) => {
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
  /** Tab stays in the pop-up, from its last control back to its first, and the other way. */
  const tab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !panel.current) return;
    const inside = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  };
  return (
    <span className={css.anchor}>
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
        {/* « Aa » is a symbol, like « B » for bold (WCAG 2.5.3), not a word to say: drawn by the style sheet, in the font
            chosen, as an icon would be, it stays out of the text of the button. That text is the word shown beside it
            with « Icônes avec libellé », « Affichage », the very name of the button: a voice command « Affichage » finds
            it, and axe (label-content-name-mismatch) no longer reads « AaAffichage ». */}
        <span aria-hidden className={css.aa} />
        <span data-icon-label>Affichage</span>
      </button>
      {open &&
        createPortal(
          <div className={css.veil}>
            <div ref={panel} id={id} role="dialog" aria-modal="true" aria-label="Affichage" className={css.panel} onKeyDown={tab}>
              <div className={css.head}>
                <h2 className={css.title}>Affichage</h2>
                <button type="button" className={css.close} onClick={() => close()}>
                  Fermer
                </button>
              </div>
              <ReglagesAffichage value={value} onChange={onChange} />
            </div>
          </div>,
          document.body,
        )}
    </span>
  );
}
