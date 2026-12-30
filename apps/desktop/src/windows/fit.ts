import { useEffect, useRef } from 'react';
import { native } from '../native/bridge';

/** A small window takes the height of what it says: nothing invisible stays over the desktop. */
export function useFit<T extends HTMLElement>() {
  const box = useRef<T>(null);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const watch = new ResizeObserver(() => native.fit(Math.ceil(element.getBoundingClientRect().height)));
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return box;
}
