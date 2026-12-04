import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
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

/** Space kept between the panel and the edges of the window, in px. */
const MARGIN = 12;
/** Under this width, the panel takes the whole width of the window (PanneauAffichage.module.css). */
const NARROW = 640;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Where the panel goes: under « Aa », aligned on its side, but always whole in the window. At 150 % and more, with the
 * airy spacing, the panel is wider than the room left by « Aa » (1024 px, « Aa » on the left of the bar): it is moved
 * back into the window instead of going out of it.
 */
function place(button: HTMLElement, panel: HTMLElement, align: 'start' | 'end'): CSSProperties {
  if (window.innerWidth < NARROW) return {};
  const anchor = button.getBoundingClientRect();
  const width = panel.offsetWidth;
  const wanted = align === 'end' ? anchor.right - width : anchor.left;
  const left = Math.max(MARGIN, Math.min(wanted, window.innerWidth - width - MARGIN));
  const top = anchor.bottom + 6;
  return { left, top, maxHeight: Math.max(160, window.innerHeight - top - MARGIN) };
}

/**
 * « Aa » opens the panel « Affichage » (DECISIONS.md, 28/11/2026, point 2 of the plan): a dialog that does not block the
 * page, so that each choice is seen at once. Entirely usable with the keyboard: the focus goes to « Mode malvoyant »,
 * Échap or « Fermer » closes, and the focus comes back to « Aa ».
 *
 * The panel is drawn at the level of the page (portal), above the bars: inside the top bar, the brand bar of the shell
 * covered its title and « Fermer » on a phone. The keyboard order stays the one of the page: Tab after the last setting
 * goes on after « Aa », Maj+Tab before « Mode malvoyant » comes back to « Aa ».
 */
export function PanneauAffichage({ value, onChange, buttonClassName, align = 'end' }: PanneauAffichageProps) {
  const [open, setOpen] = useState(false);
  const [style, setStyle] = useState<CSSProperties>({});
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const id = useId();
  const close = (focus = true) => {
    setOpen(false);
    if (focus) button.current?.focus();
  };
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      if (button.current && panel.current) setStyle(place(button.current, panel.current, align));
    };
    update();
    // The panel changes size with the text size chosen in it, the window with the device: it is placed again each time.
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update);
    if (panel.current) observer?.observe(panel.current);
    window.addEventListener('resize', update);
    window.addEventListener('scroll', update, true);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', update);
      window.removeEventListener('scroll', update, true);
    };
  }, [open, align]);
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
  /** Tab out of the panel: the page order goes on from « Aa », as if the panel were still next to it. */
  const tab = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Tab' || !panel.current || !button.current) return;
    const inside = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)];
    const first = inside[0];
    const last = inside[inside.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      close();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      const page = [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((item) => !panel.current?.contains(item));
      const next = page[page.indexOf(button.current) + 1];
      setOpen(false);
      (next ?? button.current).focus();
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
        <span aria-hidden className={css.aa}>
          Aa
        </span>
        <span data-icon-label>Affichage</span>
      </button>
      {open &&
        createPortal(
          <div ref={panel} id={id} role="dialog" aria-label="Affichage" className={css.panel} style={style} onKeyDown={tab}>
            <div className={css.head}>
              <h2 className={css.title}>Affichage</h2>
              <button type="button" className={css.close} onClick={() => close()}>
                Fermer
              </button>
            </div>
            <ReglagesAffichage value={value} onChange={onChange} />
          </div>,
          document.body,
        )}
    </span>
  );
}
