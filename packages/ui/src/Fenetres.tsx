import { createContext, use, useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { Bouton } from './Bouton';
import { Button } from './shadcn/button';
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
const Suivre = createContext<(id: string, shown: Omit<Fenetre, 'id'> | null) => void>(() => {});
/**
 * Keeps a window in step with the page that opened it (28/12/2026): `follow(id, { title, content })` replaces what an open
 * window shows, without a second press and without moving it; `follow(id, null)` closes it. Nothing happens while that
 * window is not open: it never opens one.
 */
export const useSuiviFenetre = () => use(Suivre);

const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');
/** Under this width, a window takes the whole screen. */
const NARROW = 768;
const EDGE = 16;
const TOP = 80;
const MIN = { width: 320, height: 240 };
/** Above the page and its menu, under what confirms (400) and what is announced. */
const Z = { first: 110, last: 390 };
let front = Z.first;
const toFront = () => (front = front >= Z.last ? Z.first : front + 1);

/**
 * Windows that can be moved (11/12/2026; our own since 19/12/2026, in place of mantine-window), two at most, to read two documents side by side: the first on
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
  const follow = useCallback((id: string, shown: Omit<Fenetre, 'id'> | null) => {
    setOpened((list) => {
      const known = list.find((item) => item.id === id);
      if (!known) return list;
      return shown ? list.map((item) => (item === known ? { ...known, ...shown } : item)) : list.filter((item) => item !== known);
    });
  }, []);
  const close = (closed: Opened) => {
    setOpened((list) => list.filter((item) => item.id !== closed.id));
    if (closed.opener?.isConnected) closed.opener.focus();
  };
  const place = (id: string, side: Side) => setOpened((list) => list.map((item) => (item.id === id ? { ...item, side } : item)));
  return (
    <Ouvrir value={open}>
      <Suivre value={follow}>
        {children}
        {opened.map((item) => (
          <FenetreOuverte key={item.id} item={item} onClose={() => close(item)} onPlace={(side) => place(item.id, side)} />
        ))}
      </Suivre>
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
  const [z, setZ] = useState(toFront);
  const raise = () => {
    if (z !== front) setZ(toFront());
  };
  /** Follows the pointer from where it was pressed: the header moves the window, the corner changes its size. */
  const follow = (event: PointerEvent<HTMLElement>, change: (dx: number, dy: number, from: Place) => Place) => {
    if (narrow || event.button !== 0) return;
    event.preventDefault();
    const target = event.currentTarget;
    target.setPointerCapture?.(event.pointerId);
    const from = place;
    const [x0, y0] = [event.clientX, event.clientY];
    const move = (moved: globalThis.PointerEvent) => setPlace(change(moved.clientX - x0, moved.clientY - y0, from));
    const stop = () => {
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', stop);
      target.removeEventListener('pointercancel', stop);
    };
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', stop);
    target.addEventListener('pointercancel', stop);
  };
  const moveTo = (dx: number, dy: number, from: Place): Place => ({
    ...from,
    x: Math.min(Math.max(from.x + dx, EDGE - from.width + 80), window.innerWidth - 80),
    y: Math.min(Math.max(from.y + dy, 0), window.innerHeight - 40),
  });
  const sizeTo = (dx: number, dy: number, from: Place): Place => ({
    ...from,
    width: Math.max(MIN.width, from.width + dx),
    height: Math.max(MIN.height, from.height + dy),
  });
  const onResizeKey = (event: KeyboardEvent<HTMLElement>) => {
    const step = event.shiftKey ? 64 : 16;
    const by = { ArrowRight: [step, 0], ArrowLeft: [-step, 0], ArrowDown: [0, step], ArrowUp: [0, -step] }[event.key];
    if (!by) return;
    event.preventDefault();
    setPlace((now) => sizeTo(by[0]!, by[1]!, now));
  };
  return (
    <section
      role="dialog"
      aria-label={item.title}
      className={css.root}
      data-narrow={narrow || undefined}
      style={{ left: place.x, top: place.y, width: place.width, height: place.height, zIndex: z }}
      onPointerDownCapture={raise}
      onFocusCapture={raise}
    >
      <div className={css.header} onPointerDown={(event) => follow(event, moveTo)}>
        <span className={css.title}>{item.title}</span>
      </div>
      <div className={css.content}>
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
      </div>
      {!narrow && (
        <Button
          variant="bare"

          className={css.resize}
          aria-label="Changer la taille de la fenêtre"
          title="Changer la taille de la fenêtre (flèches)"
          onPointerDown={(event) => follow(event, sizeTo)}
          onKeyDown={onResizeKey}
        />
      )}
    </section>
  );
}
