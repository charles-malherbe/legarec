import { createContext, use, useMemo, useState, type ReactNode } from 'react';
import css from './EcranApplication.module.css';
import type { StatutProps } from './Statut';

/** What a page tells the window around it: its figures (« 248 débiteurs ») and the state of its service. */
export interface FaitsDePage {
  text: string;
  status?: Pick<StatutProps, 'label' | 'tone'>;
}
/** The entry chosen in the menu beside the page; `exact`, the page is that entry itself rather than one under it. */
export interface EntreeDuMenu {
  label?: string;
  exact: boolean;
}
interface Ecran {
  menu: EntreeDuMenu;
  onFacts: (facts: FaitsDePage | null) => void;
  /** Where the bar of the page takes its buttons, and where its figures stand, right under it. */
  bar: HTMLElement | null;
  figures: HTMLElement | null;
  setBar: (element: HTMLElement | null) => void;
  setFigures: (element: HTMLElement | null) => void;
}
const EcranContext = createContext<Ecran | null>(null);
/** Null in the web application, whose pages keep their title, their subtitle and their buttons above. */
export const useEcranApplication = () => use(EcranContext);

export interface EcranApplicationProps {
  menu: EntreeDuMenu;
  onFacts: (facts: FaitsDePage | null) => void;
  children: ReactNode;
}

/**
 * The page of a software rather than of a site (26/12/2026, request of the user): no title the menu already gives, one bar
 * with the filters and the buttons, the figures in the status bar of the window.
 */
export function EcranApplication({ menu: { label, exact }, onFacts, children }: EcranApplicationProps) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [figures, setFigures] = useState<HTMLElement | null>(null);
  const value = useMemo(() => ({ menu: { label, exact }, onFacts, bar, figures, setBar, setFigures }), [label, exact, onFacts, bar, figures]);
  return <EcranContext value={value}>{children}</EcranContext>;
}

/**
 * The sections of a page (its underlined tabs), with the buttons of the page at the end of their line in the desktop
 * application (27/12/2026): alone, they took a line of their own. Nothing changes in the web application.
 */
export function LigneSections({ children }: { children: ReactNode }) {
  const { setBar, setFigures } = useEcranApplication() ?? {};
  if (!setBar) return children;
  return (
    <>
      <div className={css.sections}>
        {children}
        <div ref={setBar} className={css.buttons} />
      </div>
      <div ref={setFigures} className={css.figures} />
    </>
  );
}
