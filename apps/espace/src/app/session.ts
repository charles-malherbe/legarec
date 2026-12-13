import { staffSessionAnswer, type LockedSession, type Session } from '@legarec/contracts';
import { finishSignOut, onSessionChanged, onSessionLocked, onSessionLost, signOut, tellSessionChanged } from '@legarec/platform';
import type { ReponseDeverrouillage } from '@legarec/ui';
import { useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef } from 'react';
import { z } from 'zod';
import { api, ApiError } from './api';

export const SESSION_KEY = ['session'];
const everythingElse = { predicate: ({ queryKey }: Query) => queryKey[0] !== SESSION_KEY[0] };
/** Behind the lock screen (12/12/2026): whom it greets, nothing else. */
export const isLocked = (data: Session | LockedSession | null | undefined): data is LockedSession => !!data && 'locked' in data;

export function useSession() {
  const client = useQueryClient();
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<Session | LockedSession | null> => {
      const before = client.getQueryData<Session | LockedSession | null>(SESSION_KEY);
      if (!(await finishSignOut())) return null;
      try {
        const now = await api(staffSessionAnswer, '/auth/session');
        // Someone else signed in from another tab: nothing of what the former one was shown stays.
        if (!isLocked(now) && !isLocked(before) && before && before.userId !== now.userId) void client.resetQueries(everythingElse);
        return now;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Infinity,
    // Without any answer yet, it is asked again until there is one.
    refetchInterval: (query) => (query.state.status === 'error' && query.state.data === undefined ? 10_000 : false),
  });
}

/** Follows the end of the session, however it came: the screen goes back to the sign-in, and keeps nothing. */
export function useSessionEnd() {
  const client = useQueryClient();
  const { data } = useSession();
  const known = useRef(false);
  useEffect(() => onSessionLost(() => void client.invalidateQueries({ queryKey: SESSION_KEY })), [client]);
  // Locked here or in another tab: the API now answers who is there, and nothing else.
  useEffect(() => onSessionLocked(() => void client.invalidateQueries({ queryKey: SESSION_KEY })), [client]);
  // Opened or closed from another tab: nothing stays on screen until the API has said who is there.
  useEffect(
    () =>
      onSessionChanged(() => {
        known.current = false;
        void client.resetQueries({ queryKey: SESSION_KEY });
        client.removeQueries(everythingElse);
      }),
    [client],
  );
  useEffect(() => {
    // Locked: nothing of the page stays readable behind the lock screen.
    if (isLocked(data)) client.removeQueries(everythingElse);
    if (data === null) {
      client.removeQueries(everythingElse);
      if (known.current) tellSessionChanged();
    }
    known.current = !!data && !isLocked(data);
  }, [client, data]);
}

/**
 * What the lock screen does (12/12/2026): the code is sent, and the session is asked again, here and in the other tabs.
 * The fifth wrong code closes the session: the sign-in page follows.
 */
export function useUnlock() {
  const client = useQueryClient();
  const again = async () => {
    tellSessionChanged();
    await client.invalidateQueries({ queryKey: SESSION_KEY });
  };
  const unlock = async (code: string): Promise<ReponseDeverrouillage> => {
    try {
      await api(z.undefined(), '/auth/unlock', { method: 'POST', body: { code } });
      await again();
      return { ok: true };
    } catch (error) {
      if (!(error instanceof ApiError)) return { ok: false };
      const body = error.body as { code?: string; attemptsLeft?: number; closed?: boolean } | undefined;
      // Opened meanwhile from another tab.
      if (error.status === 409 && body?.code === 'NOT_LOCKED') {
        await again();
        return { ok: true };
      }
      if (error.status === 423 && body?.closed) {
        await again();
        return { ok: false, closed: true };
      }
      if (error.status === 401) {
        await again();
        return { ok: false };
      }
      return { ok: false, ...(body?.attemptsLeft === undefined ? {} : { attemptsLeft: body.attemptsLeft }) };
    }
  };
  // « Se déconnecter » and « Code oublié ? »: a real sign-out.
  const leave = async () => {
    await signOut();
    client.clear();
    client.setQueryData(SESSION_KEY, null);
  };
  return { unlock, signOut: () => void leave() };
}

/** Whoever the screen was opened for, until it is closed: never the gap between two sessions. */
export const CurrentUser = createContext<Session | null>(null);
export function useCurrentUser(): Session {
  const user = use(CurrentUser);
  if (!user) throw new Error('No session');
  return user;
}

export function useUpdatePreferences() {
  const client = useQueryClient();
  return async (preferences: Partial<Session['preferences']>) => {
    const current = client.getQueryData<Session | LockedSession | null>(SESSION_KEY);
    if (!current || isLocked(current)) return;
    const next = { ...current, preferences: { ...current.preferences, ...preferences } };
    client.setQueryData(SESSION_KEY, next);
    await api(z.undefined(), '/auth/preferences', { method: 'PUT', body: next.preferences });
  };
}
