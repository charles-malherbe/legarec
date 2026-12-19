import { createContext, useContext } from 'react';
import { useChange } from '../../app/data';

/** The page Appels shows its examples (`demo` of the API, 11/12/2026): nothing it does is sent. */
export const CallsDemo = createContext(false);
/**
 * 3CX without its API: the licence of 4 extensions (`licence` of the API, 19/12/2026), or the demonstration, which shows
 * it. The call leaves from the 3CX app; Legarec times it and keeps its sheet, and pilots nothing.
 */
export const CallsNoApi = createContext(false);

/**
 * `useChange` of the page Appels: in the demonstration, a sheet, a number or a hang-up changes nothing, as if accepted,
 * and the examples stay as they are; otherwise the API.
 */
export function useCallsChange(): ReturnType<typeof useChange> {
  const real = useChange();
  const demo = useContext(CallsDemo);
  return demo ? ((() => Promise.resolve(undefined)) as unknown as ReturnType<typeof useChange>) : real;
}
