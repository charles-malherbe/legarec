import { useEffect, useState } from 'react';

/**
 * The value, once it has stopped changing for `wait` milliseconds (a search typed letter by letter, a text checked as one
 * writes). Same shape as the hook of Mantine it replaces (19/12/2026): the first value at once, then the settled ones.
 */
export function useDebouncedValue<T>(value: T, wait: number): readonly [T] {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), wait);
    return () => clearTimeout(timer);
  }, [value, wait]);
  return [settled] as const;
}
