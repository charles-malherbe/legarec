import { nativeHost } from '@legarec/platform';
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icone } from './Icone';
import { Button } from './shadcn/button';
import { TexteIdentifiants } from './Identifiant';
import css from './Toast.module.css';

type ToastTone = 'success' | 'danger' | 'info';
export interface ToastProps {
  open: boolean;
  message: string;
  /** How many times it was said in a row: « 2 fois ». */
  times?: number;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  /** A second action, under the message with the first. */
  moreLabel?: string;
  onMore?: () => void;
  onClose?: () => void;
}
const ICON = { success: 'check-circle', danger: 'alert', info: 'info' } as const;

export function Toast({ open, message, times = 1, tone = 'success', actionLabel, onAction, moreLabel, onMore, onClose }: ToastProps) {
  if (!open) return null;
  return (
    <div className={css.wrap}>
      <div role={tone === 'danger' ? 'alert' : 'status'} className={css.root} data-tone={tone} data-application={!!nativeHost() || undefined}>
        <span className={css.icon}>
          <Icone icon={ICON[tone]} size={18} />
        </span>
        <span className={css.message}>
          <TexteIdentifiants text={message} />
          {times > 1 && <span className={css.times}> {times} fois</span>}
          {actionLabel && moreLabel && (
            <span className={css.actions}>
              <Button variant="bare" className={css.action} onClick={onAction}>
                {actionLabel}
              </Button>
              <Button variant="bare" className={css.action} onClick={onMore}>
                {moreLabel}
              </Button>
            </span>
          )}
        </span>
        {actionLabel && !moreLabel && (
          <Button variant="bare" className={css.action} onClick={onAction}>
            {actionLabel}
          </Button>
        )}
        <Button variant="bare" className={css.close} aria-label="Fermer la notification" onClick={onClose}>
          <Icone icon="x" size={16} />
        </Button>
      </div>
    </div>
  );
}

export interface ToastRequest {
  message: string;
  tone?: ToastTone;
  undo?: () => void;
  /** Another action than « Annuler »: « Ouvrir » on a notification just received. Never with `undo`. */
  action?: { label: string; run: () => void };
  /** A second one beside `action`: « Afficher dans le dossier » after « Ouvrir ». */
  more?: { label: string; run: () => void };
}
/** Cards the application draws itself (a notification just received), kept by the same rules as the messages. */
export interface Cards {
  /** The next one with the same name takes its place. */
  show: (name: string, card: (close: () => void) => ReactNode) => void;
  close: (name: string) => void;
}
const CardsContext = createContext<Cards | null>(null);
const ToastContext = createContext<((request: ToastRequest) => void) | null>(null);
/** Messages on screen at once. */
const SHOWN = 3;

interface Shown {
  id: number;
  times: number;
  request: ToastRequest;
  name?: string;
  card?: (close: () => void) => ReactNode;
  /** « Messages persistants » (panel « Affichage »): kept until closed, at the top of the page, to be read with a magnifier. */
  persistent: boolean;
}

/** The same words again, with nothing to press: one message counts them. An action stays with what it is about. */
const repeats = (before: ToastRequest, next: ToastRequest) =>
  before.message === next.message && before.tone === next.tone && ![before, next].some((request) => request.undo ?? request.action);

/** One message on screen: closed after `duration`, the time stopped while the mouse or the focus is on it. */
function ShownToast({ shown, duration, onClose }: { shown: Shown; duration: number; onClose: (id: number) => void }) {
  const { request, persistent, id, times, card } = shown;
  const [held, setHeld] = useState(false);
  const left = useRef(duration);
  useEffect(() => {
    if (persistent || held) return;
    const started = Date.now();
    const timer = setTimeout(() => onClose(id), left.current);
    return () => {
      clearTimeout(timer);
      left.current -= Date.now() - started;
    };
  }, [persistent, held, id, onClose]);
  const button = request.undo ? { label: 'Annuler', run: request.undo } : request.action;
  return (
    <div
      className={css.item}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setHeld(false);
      }}
    >
      {card ? (
        card(() => onClose(id))
      ) : (
        <Toast
          open
          message={request.message}
          times={times}
          tone={request.tone}
          actionLabel={button?.label}
          onAction={() => {
            button?.run();
            onClose(id);
          }}
          moreLabel={button && request.more?.label}
          onMore={() => {
            request.more?.run();
            onClose(id);
          }}
          onClose={() => onClose(id)}
        />
      )}
    </div>
  );
}

/**
 * The messages (our own list since 19/12/2026, as the notifications of Mantine did from 11/12/2026): several at once, each
 * kept while the mouse is on one. Their look stays that of `Toast`, which also says each one to screen readers. One list per
 * provider: another person signed in sees nothing of the former one.
 */
export function ToastProvider({ children, duration = 8000 }: { children: ReactNode; duration?: number }) {
  const [list, setList] = useState<Shown[]>([]);
  const count = useRef(0);
  const close = useCallback((id: number) => setList((now) => now.filter((shown) => shown.id !== id)), []);
  const add = useCallback((request: ToastRequest, name?: string, card?: Shown['card']) => {
    const persistent = document.documentElement.dataset.messages === 'persistent';
    const id = (count.current += 1);
    setList((shown) => {
      const same = shown.find((other) => (name ? other.name === name : !other.name && repeats(other.request, request)));
      const now = shown.filter((other) => other !== same);
      // The latest is read at once: it takes the place of the oldest, which would otherwise make it wait. A persistent one
      // keeps its place until it is closed.
      const kept = !persistent && now.length >= SHOWN ? now.slice(now.length - SHOWN + 1) : now;
      return [...kept, { id, times: (same?.times ?? 0) + 1, request, name, card, persistent }];
    });
  }, []);
  const show = useCallback((request: ToastRequest) => add(request), [add]);
  const cards = useMemo<Cards>(
    () => ({
      show: (name, card) => add({ message: name }, name, card),
      close: (name) => setList((now) => now.filter((shown) => shown.name !== name)),
    }),
    [add],
  );
  const at = (persistent: boolean) => list.filter((shown) => shown.persistent === persistent);
  return (
    <ToastContext value={show}>
      <CardsContext value={cards}>{children}</CardsContext>
      {/* Above a window (`FenetreModale`, `Confirm`: 400), so that what an action in it says is seen (19/12/2026). */}
      {(['bottom', 'top'] as const).map((place) => {
        const here = at(place === 'top');
        return here.length === 0 ? null : (
          <div key={place} className={css.region} data-place={place}>
            {here.map((shown) => (
              <ShownToast key={shown.id} shown={shown} duration={duration} onClose={close} />
            ))}
          </div>
        );
      })}
    </ToastContext>
  );
}

export function useToast() {
  const show = use(ToastContext);
  if (!show) throw new Error('ToastProvider is missing');
  return show;
}

export function useCards() {
  const cards = use(CardsContext);
  if (!cards) throw new Error('ToastProvider is missing');
  return cards;
}

/** For a component that may be shown outside a provider (a « Bientôt » button in a demonstration page): null there. */
export function useToastIfAny() {
  return use(ToastContext);
}
