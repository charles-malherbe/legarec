import { Window } from '@gfazioli/mantine-window';
import '@gfazioli/mantine-window/styles.layer.css';
import { createContext, use, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Bouton } from './Bouton';
import css from './Fenetres.module.css';

export interface Fenetre {
  /** One window for each: opened again, it only comes back to the front. */
  id: string;
  title: string;
  content: ReactNode;
}
type Side = 'left' | 'right';
interface Opened extends Fenetre {
  side: Side;
  opener: HTMLElement | null;
}

const Ouvrir = createContext<(fenetre: Fenetre) => void>(() => {});
export const useFenetre = () => use(Ouvrir);

const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');
/** Under this width, a window takes the whole screen. */
const NARROW = 768;
const EDGE = 16;
const TOP = 80;

/**
 * Windows that can be moved (mantine-window, 11/12/2026), two at most, to read two documents side by side: the first on
 * the left, the second on the right where the buttons that open them are last covered, a third in place of the oldest. Nothing behind them is blocked. With the keyboard:
 * « À gauche » and « À droite », the corner to resize, Escape to close. Leaving the page closes them.
 */
export function FenetresProvider({ children }: { children: ReactNode }) {
  const [opened, setOpened] = useState<Opened[]>([]);
  const { pathname } = useLocation();
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) {
    setShownOn(pathname);
    setOpened([]);
  }
  const open = useCallback((fenetre: Fenetre) => {
    const opener = document.activeElement as HTMLElement | null;
    setOpened((list) => {
      const known = list.find((item) => item.id === fenetre.id);
      if (known) return [...list.filter((item) => item !== known), { ...known, ...fenetre, opener }];
      const kept = list.slice(-1);
      return [...kept, { ...fenetre, opener, side: kept[0] ? other(kept[0].side) : 'left' }];
    });
  }, []);
  const close = (closed: Opened) => {
    setOpened((list) => list.filter((item) => item.id !== closed.id));
    if (closed.opener?.isConnected) closed.opener.focus();
  };
  const place = (id: string, side: Side) => setOpened((list) => list.map((item) => (item.id === id ? { ...item, side } : item)));
  return (
    <Ouvrir value={open}>
      {children}
      {opened.map((item) => (
        <FenetreOuverte key={item.id} item={item} onClose={() => close(item)} onPlace={(side) => place(item.id, side)} />
      ))}
    </Ouvrir>
  );
}

interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}
function placeOf(side: Side): Place {
  const { innerWidth, innerHeight } = window;
  if (innerWidth < NARROW) return { x: 0, y: 0, width: innerWidth, height: innerHeight };
  const width = Math.floor(innerWidth / 2 - EDGE * 1.5);
  return { x: side === 'left' ? EDGE : innerWidth - width - EDGE, y: TOP, width, height: Math.max(240, innerHeight - TOP - EDGE) };
}

function FenetreOuverte({ item, onClose, onPlace }: { item: Opened; onClose: () => void; onPlace: (side: Side) => void }) {
  const [place, setPlace] = useState(() => placeOf(item.side));
  const [narrow, setNarrow] = useState(() => window.innerWidth < NARROW);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const resize = () => {
      setNarrow(window.innerWidth < NARROW);
      setPlace(placeOf(item.side));
    };
    window.addEventListener('resize', resize);
    return () => window.removeEventListener('resize', resize);
  }, [item.side]);
  const put = (side: Side) => {
    setPlace(placeOf(side));
    onPlace(side);
  };
  return (
    <Window
      opened
      id={item.id}
      title={item.title}
      {...place}
      onPositionChange={(next) => setPlace((now) => ({ ...now, ...next }))}
      onSizeChange={(next) => setPlace((now) => ({ ...now, ...next }))}
      minWidth={narrow ? 0 : 320}
      minHeight={narrow ? 0 : 240}
      draggable={narrow ? 'none' : 'header'}
      resizable={narrow ? 'none' : 'both'}
      resizeHandleLabel="Changer la taille de la fenêtre"
      collapsable={false}
      withCollapseButton={false}
      withCloseButton={false}
      withToolsButton={false}
      withScrollArea={false}
      radius={narrow ? 0 : 'md'}
      shadow="lg"
      withBorder
      // Above the page and its menu, under what confirms and what is announced.
      initialZIndex={110}
      maxZIndex={390}
      classNames={{ root: css.root, header: css.header, title: css.title, content: css.content }}
    >
      <div
        ref={box}
        tabIndex={-1}
        className={css.box}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented) return;
          event.stopPropagation();
          onClose();
        }}
      >
        <div className={css.actions}>
          {!narrow && (
            <>
              <Bouton variant="ghost" size="sm" icon="arrow-left" label="À gauche" ariaLabel={`À gauche : ${item.title}`} onPress={() => put('left')} />
              <Bouton variant="ghost" size="sm" icon="arrow-right" label="À droite" ariaLabel={`À droite : ${item.title}`} onPress={() => put('right')} />
            </>
          )}
          <Bouton variant="secondary" size="sm" icon="x" label="Fermer" ariaLabel={`Fermer : ${item.title}`} onPress={onClose} />
        </div>
        <div className={css.body}>{item.content}</div>
      </div>
    </Window>
  );
}
