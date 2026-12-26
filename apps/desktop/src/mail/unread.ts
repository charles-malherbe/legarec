import { useEffect, useSyncExternalStore } from 'react';
import { native } from '../native/bridge';

/** The provider is asked this often: the native side keeps its line open meanwhile. */
const EVERY = 120_000;
type Counts = Readonly<Record<string, number>>;
const NONE: Counts = {};
let counts = NONE;
/** Whose counts they are: an answer that comes once they left, or for another person, is dropped. */
let turn = 0;
const listeners = new Set<() => void>();
const set = (next: Counts) => {
  counts = next;
  for (const tell of listeners) tell();
};
const listen = (tell: () => void) => {
  listeners.add(tell);
  return () => void listeners.delete(tell);
};

/** The messages not read of each personal mailbox, by its address (26/12/2026, request of the user). */
export const useUnread = (): Counts => useSyncExternalStore(listen, () => counts);
export const totalOf = (all: Counts) => Object.values(all).reduce((sum, count) => sum + count, 0);
/** « 7 », « 99+ »; nothing at zero. */
export const pill = (count: number | undefined) => (count ? (count > 99 ? '99+' : count) : undefined);

/** Asks every mailbox; one that does not answer keeps its last count. */
export async function countUnread(owner: string): Promise<void> {
  const asked = turn;
  const found = await native.mailUnread(owner).catch(() => null);
  if (found && asked === turn) set({ ...counts, ...Object.fromEntries(found.map(({ address, unread }) => [address, unread])) });
}
export const oneRead = (address: string) => {
  if (counts[address]) set({ ...counts, [address]: counts[address] - 1 });
};
export const forgetUnread = (address: string) => set(Object.fromEntries(Object.entries(counts).filter(([known]) => known !== address)));

/** While somebody is signed in, in the main window alone: the next question waits for the answer to the last one. */
export function useWatchUnread(owner: string): void {
  useEffect(() => {
    let timer: number | undefined;
    let live = true;
    const ask = async () => {
      await countUnread(owner);
      if (live) timer = window.setTimeout(() => void ask(), EVERY);
    };
    void ask();
    return () => {
      live = false;
      window.clearTimeout(timer);
      turn += 1;
      set(NONE);
    };
  }, [owner]);
}
