import { createNotificationsStore, hideNotification, Notifications, showNotification, type NotificationData } from '@mantine/notifications';
import '@mantine/notifications/styles.layer.css';
import { createContext, use, useCallback, useId, useRef, useState, type ReactNode } from 'react';
import { Icone } from './Icone';
import { TexteIdentifiants } from './Identifiant';
import css from './Toast.module.css';

type ToastTone = 'success' | 'danger' | 'info';
export interface ToastProps {
  open: boolean;
  message: string;
  tone?: ToastTone;
  actionLabel?: string;
  onAction?: () => void;
  onClose?: () => void;
}
const ICON = { success: 'check-circle', danger: 'alert', info: 'info' } as const;

export function Toast({ open, message, tone = 'success', actionLabel, onAction, onClose }: ToastProps) {
  if (!open) return null;
  return (
    <div className={css.wrap}>
      <div role={tone === 'danger' ? 'alert' : 'status'} className={css.root} data-tone={tone}>
        <span className={css.icon}>
          <Icone icon={ICON[tone]} size={18} />
        </span>
        <span className={css.message}>
          <TexteIdentifiants text={message} />
        </span>
        {actionLabel && (
          <button type="button" className={css.action} onClick={onAction}>
            {actionLabel}
          </button>
        )}
        <button type="button" className={css.close} aria-label="Fermer la notification" onClick={onClose}>
          <Icone icon="x" size={16} />
        </button>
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
}
const ToastContext = createContext<((request: ToastRequest) => void) | null>(null);
/** Messages on screen at once. */
const SHOWN = 3;

/**
 * The messages, shown by the notifications system of Mantine (11/12/2026): several at once, each kept while the mouse is
 * on one. Their look stays that of `Toast`, which also says each one to screen readers. One store per provider: another
 * person signed in sees nothing of the former one.
 */
export function ToastProvider({ children, duration = 8000 }: { children: ReactNode; duration?: number }) {
  const [store] = useState(createNotificationsStore);
  const prefix = useId();
  const count = useRef(0);
  const show = useCallback(
    ({ message, tone, undo, action }: ToastRequest) => {
      const id = `${prefix}-${(count.current += 1)}`;
      const close = () => void hideNotification(id, store);
      const button = undo ? { label: 'Annuler', run: undo } : action;
      // « Messages persistants » (panel « Affichage »): the message stays until it is closed, at the top of the page, to be
      // read with a magnifier.
      const persistent = document.documentElement.dataset.messages === 'persistent';
      // The latest is read at once: it takes the place of the oldest, which would otherwise make it wait. A persistent one
      // keeps its place until it is closed.
      const oldest = store.getState().notifications;
      if (!persistent && oldest.length >= SHOWN && oldest[0]?.id) hideNotification(oldest[0].id, store);
      const render = () => (
        <Toast
          open
          message={message}
          tone={tone}
          actionLabel={button?.label}
          onAction={() => {
            button?.run();
            close();
          }}
          onClose={close}
        />
      );
      const shown: NotificationData = {
        id,
        message,
        // The message inside has its own role (status, or alert when something failed): said once.
        role: 'presentation',
        renderNotification: render,
        position: persistent ? 'top-center' : 'bottom-right',
        ...(persistent ? { autoClose: false } : {}),
      };
      showNotification(shown, store);
    },
    [prefix, store],
  );
  return (
    <ToastContext value={show}>
      {children}
      <Notifications
        store={store}
        autoClose={duration}
        limit={SHOWN}
        // Above a window (`FenetreModale`, `Confirm`: 400), so that what an action in it says is seen (19/12/2026).
        zIndex={450}
        containerWidth={480}
        notificationMaxHeight="60vh"
        // A swipe would lose « Annuler » without a word: the button closes.
        allowDragDismiss={false}
        allowScrollDismiss={false}
        classNames={{ root: css.region }}
      />
    </ToastContext>
  );
}

export function useToast() {
  const show = use(ToastContext);
  if (!show) throw new Error('ToastProvider is missing');
  return show;
}

/** For a component that may be shown outside a provider (a « Bientôt » button in a demonstration page): null there. */
export function useToastIfAny() {
  return use(ToastContext);
}
