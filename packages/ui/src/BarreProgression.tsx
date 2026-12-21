import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import css from './BarreProgression.module.css';

/** Under it, a load says nothing: the bar would only blink. */
export const PROGRESSION_DELAY = 300;

/** The pages whose code is being loaded. */
let pages = 0;
const readers = new Set<() => void>();
const count = (by: number) => {
  pages += by;
  readers.forEach((read) => read());
};
const subscribe = (read: () => void) => {
  readers.add(read);
  return () => readers.delete(read);
};

/** In place of a page whose code is being loaded (`fallback` of a Suspense): nothing but the bar at the top. */
export function ChargementDePage() {
  useEffect(() => {
    count(1);
    return () => count(-1);
  }, []);
  return null;
}

const still = () => document.documentElement.dataset.motion === 'reduced' || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);

/**
 * A thin bar at the top of the window (11/12/2026; our own since 19/12/2026, in place of Mantine's NavigationProgress) while
 * a page or its first figures take their time: it runs towards the end without reaching it, then fills and leaves. What
 * is read again behind what is already shown moves nothing; nor does anything when the animations are reduced, on the
 * device or in the panel « Affichage ». Hidden from screen readers: each list says by itself that it loads.
 */
export function BarreProgression() {
  const reading = useIsFetching({ predicate: ({ state }) => state.data === undefined });
  const loading = useSyncExternalStore(subscribe, () => pages);
  const busy = reading + loading > 0;
  // null: no bar; a number: how far it has gone, in %.
  const [progress, setProgress] = useState<number | null>(null);
  useEffect(() => {
    if (!busy || still()) return;
    let shown = false;
    let step: number | undefined;
    const timer = window.setTimeout(() => {
      shown = true;
      setProgress(10);
      // Ever slower, never past 90 %: the end comes with the answer.
      step = window.setInterval(() => setProgress((now) => (now === null ? null : now + (90 - now) * 0.1)), 200);
    }, PROGRESSION_DELAY);
    return () => {
      window.clearTimeout(timer);
      window.clearInterval(step);
      if (shown) setProgress(100);
    };
  }, [busy]);
  useEffect(() => {
    if (progress !== 100) return;
    const timer = window.setTimeout(() => setProgress(null), 300);
    return () => window.clearTimeout(timer);
  }, [progress]);
  if (progress === null) return null;
  return (
    <div aria-hidden className={css.root} data-shown>
      <div className={css.bar} style={{ width: `${progress}%` }} />
    </div>
  );
}
