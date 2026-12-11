import { createContext, useContext } from 'react';
import { useChange } from '../../app/data';

/** The page Appels shows its examples (`demo` of the API, 11/12/2026): nothing it does is sent. */
export const CallsDemo = createContext(false);

/**
 * `useChange` of the page Appels: in the demonstration, a sheet, a number or a hang-up changes nothing, as if accepted,
 * and the examples stay as they are; otherwise the API.
 */
export function useCallsChange(): ReturnType<typeof useChange> {
  const real = useChange();
  const demo = useContext(CallsDemo);
  return demo ? ((() => Promise.resolve(undefined)) as unknown as ReturnType<typeof useChange>) : real;
}
