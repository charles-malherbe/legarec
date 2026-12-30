import { createContext, use, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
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
/** What a page filters by words: its name (« Filtrer les débiteurs »), what it holds, how it is changed. */
export interface RechercheDePage {
  label: string;
  query: string;
  onQuery: (value: string) => void;
}
interface Ecran {
  menu: EntreeDuMenu;
  onFacts: (facts: FaitsDePage | null) => void;
  onSearch?: (id: string, search: RechercheDePage | null) => void;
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
  /** The window has one search field, in its title bar (28/12/2026): each page hands it the words its list is filtered by. */
  onSearch?: (id: string, search: RechercheDePage | null) => void;
  children: ReactNode;
}

/**
 * The page of a software rather than of a site (26/12/2026, request of the user): no title the menu already gives, one bar
 * with the filters and the buttons, the figures in the status bar of the window.
 */
export function EcranApplication({ menu: { label, exact }, onFacts, onSearch, children }: EcranApplicationProps) {
  const [bar, setBar] = useState<HTMLElement | null>(null);
  const [figures, setFigures] = useState<HTMLElement | null>(null);
  const value = useMemo(
    () => ({ menu: { label, exact }, onFacts, onSearch, bar, figures, setBar, setFigures }),
    [label, exact, onFacts, onSearch, bar, figures],
  );
  return <EcranContext value={value}>{children}</EcranContext>;
}

/**
 * No second search field in the desktop application (request of the user, 28/12/2026): a page that filters its list by
 * words hands them to the search of the title bar, which offers « filtrer cette page » among its results. True when the
 * window took it: the page then draws no field of its own. Always false in the web application, whose pages keep theirs.
 */
export function useRechercheDePage(search: RechercheDePage | null): boolean {
  const onSearch = use(EcranContext)?.onSearch;
  const id = useId();
  const change = useRef(search?.onQuery);
  useEffect(() => {
    change.current = search?.onQuery;
  });
  const label = search?.label;
  const query = search?.query;
  useEffect(() => {
    if (!onSearch || label === undefined) return undefined;
    onSearch(id, { label, query: query ?? '', onQuery: (value) => change.current?.(value) });
    return () => onSearch(id, null);
  }, [onSearch, id, label, query]);
  return !!onSearch && !!search;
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
