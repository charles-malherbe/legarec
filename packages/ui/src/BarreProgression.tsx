import { createNprogress, NavigationProgress } from '@mantine/nprogress';
import '@mantine/nprogress/styles.layer.css';
import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';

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
 * A thin bar at the top of the window (Mantine NavigationProgress, 11/12/2026) while a page or its first figures take
 * their time. What is read again behind what is already shown moves nothing; nor does anything when the animations are
 * reduced, on the device or in the panel « Affichage ». Hidden from screen readers: each list says by itself that it loads.
 */
export function BarreProgression() {
  const [[store, bar]] = useState(createNprogress);
  const reading = useIsFetching({ predicate: ({ state }) => state.data === undefined });
  const loading = useSyncExternalStore(subscribe, () => pages);
  const busy = reading + loading > 0;
  useEffect(() => {
    if (!busy || still()) return;
    let shown = false;
    const timer = window.setTimeout(() => {
      shown = true;
      bar.start();
    }, PROGRESSION_DELAY);
    return () => {
      window.clearTimeout(timer);
      if (shown) bar.complete();
    };
  }, [busy, bar]);
  return <NavigationProgress store={store} color="var(--marine-text)" size={3} aria-hidden />;
}
