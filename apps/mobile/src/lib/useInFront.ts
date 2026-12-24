import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

/** False as soon as the phone shows something else: what must not be read in its list of applications is hidden meanwhile. */
export function useInFront(): boolean {
  const [front, setFront] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => setFront(state === 'active'));
    return () => watch.remove();
  }, []);
  return front;
}
