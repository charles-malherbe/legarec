import { formatTime } from '@legarec/contracts';
import { nativeHost } from '@legarec/platform';
import { useEffect, useState, type ReactNode } from 'react';
import { Marque } from './Marque';
import css from './CadreMarine.module.css';

/** « 03 h 05 », as the other sentences of the portals write a time, never cut between its figures. */
export const timeText = (iso: string) => formatTime(iso).replace(':', '\u00a0h\u00a0');
const dayText = (time: number) => {
  const day = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Europe/Paris' }).format(time);
  return day.charAt(0).toUpperCase() + day.slice(1);
};
/**
 * The time, again at each new minute and when the tab is shown again (a hidden tab slows its timers): the clock and
 * « il y a 27 min » follow it, without a word to screen readers.
 */
export function useNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer = 0;
    const tick = () => {
      setNow(Date.now());
      timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    };
    timer = window.setTimeout(tick, 60_000 - (Date.now() % 60_000));
    const shown = () => {
      if (document.visibilityState === 'visible') setNow(Date.now());
    };
    document.addEventListener('visibilitychange', shown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, []);
  return now;
}

/** The time and the date, in large: on the lock screen only, not to sign in (26/12/2026, request of the user). */
function Horloge() {
  const now = useNow();
  return (
    <>
      <p className={css.clock}>
        <time dateTime={new Date(now).toISOString()}>{timeText(new Date(now).toISOString())}</time>
      </p>
      <p className={css.today}>{dayText(now)}</p>
    </>
  );
}

/**
 * The navy of the firm all around a card (14/12/2026, the lock screen; 25/12/2026, the sign-in screens of the desktop
 * application). With `clock`, the lock screen: on a wide screen, the brand, the portal, the time and the date on the left, the card
 * on the right. Without it, to sign in: one column in the middle, the brand over the card (26/12/2026). In the
 * application, the window is moved by any empty place of it, as by a title bar.
 */
export function CadreMarine({ children, clock }: { children: ReactNode; clock?: boolean }) {
  const native = !!nativeHost();
  const drag = { 'data-tauri-drag-region': native ? '' : undefined };
  return (
    <div data-brand data-application={native || undefined} data-clock={clock || undefined} {...drag} className={css.root}>
      <header className={css.side} data-dark {...drag}>
        <Marque size="lg" />
        {clock && (
          <div className={css.moment} {...drag}>
            <span className={css.kicker}>Portail interne Legarec</span>
            <Horloge />
          </div>
        )}
      </header>
      {children}
    </div>
  );
}
