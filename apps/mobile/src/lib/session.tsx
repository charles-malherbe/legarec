import { hasDelegation, lockedSession, loginResponse, setCentsSeparator, staffSessionAnswer, type LockedSession, type Session } from '@legarec/contracts';
import { focusManager, QueryClient, useQuery, useQueryClient } from '@tanstack/react-query';
import { createContext, use, useEffect, useMemo, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { z } from 'zod';
import { api, onCentsSeparator, onSessionLocked, onSessionLost } from './api';
import { takeAsked } from './asked';
import { forget } from './biometrics';
import { ApiError, OfflineError } from './client';
import { forgetFiles } from './files';
import { clear } from './push';
import { clearWidget } from './widget';

const SESSION = ['session'];
type Known = Session | LockedSession | null;
export const isLocked = (data: Known | undefined): data is LockedSession => lockedSession.safeParse(data).success;

/** In memory only: what was read of a case goes with the application. */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      retry: (count, error) => error instanceof OfflineError && count < 1,
    },
  },
});
const everythingElse = { predicate: ({ queryKey }: { queryKey: readonly unknown[] }) => queryKey[0] !== SESSION[0] };

/** Back in front: what is shown is asked again, the session first. */
AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
// Before the first amount is written.
onCentsSeparator(setCentsSeparator);

export function useSession() {
  const client = useQueryClient();
  const query = useQuery({
    queryKey: SESSION,
    queryFn: async (): Promise<Known> => {
      try {
        return await api(staffSessionAnswer, '/auth/session', { background: true });
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 0,
  });
  useEffect(() => {
    const again = () => void client.invalidateQueries({ queryKey: SESSION });
    const forget = [onSessionLost(again), onSessionLocked(again)];
    return () => forget.forEach((stop) => stop());
  }, [client]);
  // Closed or locked: nothing of what was read stays behind the sign-in or the lock screen.
  const closed = query.data === null || isLocked(query.data);
  useEffect(() => {
    if (!closed) return;
    client.removeQueries(everythingElse);
    forgetFiles();
  }, [client, closed]);
  // The code kept for the finger goes with the session it opened.
  const signedOut = query.data === null;
  useEffect(() => {
    if (!signedOut) return;
    void forget();
    void clear();
    clearWidget();
  }, [signedOut]);
  return query;
}

const Current = createContext<Session | null>(null);
export function SessionProvider({ session, children }: { session: Session; children: ReactNode }) {
  return <Current value={session}>{children}</Current>;
}
export function useUser(): Session {
  const session = use(Current);
  if (!session) throw new Error('No session');
  return session;
}
export const actsForDirector = (session: Session) => session.role === 'COLLECTION_MANAGER' && hasDelegation(session, 'ADMINISTRATIVE');

const nothing = z.undefined();
export function useAuth() {
  const client = useQueryClient();
  return useMemo(() => {
    const opened = async (session: Session | null) => {
      client.removeQueries(everythingElse);
      if (session) client.setQueryData(SESSION, session);
      else await client.invalidateQueries({ queryKey: SESSION });
    };
    return {
      signIn: (identifier: string, password: string, remember: boolean) =>
        api(loginResponse, '/auth/login', { method: 'POST', body: { identifier, password, portal: 'espace', remember } }),
      secondFactor: (method: 'TOTP' | 'BACKUP_CODE', code: string) => api(loginResponse, '/auth/two-factor', { method: 'POST', body: { method, code } }),
      opened,
      /** `accepted`: what is done with a code the API has accepted, before the pages open. */
      unlock: async (code: string, accepted?: () => Promise<void>) => {
        await api(nothing, '/auth/unlock', { method: 'POST', body: { code } });
        await accepted?.();
        await client.invalidateQueries({ queryKey: SESSION });
      },
      lock: async () => {
        await api(nothing, '/auth/lock', { method: 'POST' });
        await client.invalidateQueries({ queryKey: SESSION });
      },
      /** The screen is emptied once the API has closed the session: without a network, it says so rather than pretend. */
      signOut: async () => {
        try {
          await api(nothing, '/auth/logout', { method: 'POST' });
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 401)) throw error;
        }
        // The next person starts from the home page, not from the last page that a link or the widget opened for this one.
        takeAsked();
        client.removeQueries(everythingElse);
        client.setQueryData(SESSION, null);
      },
      /** Shown at once, on every device of the person; what the account holds comes back if the API refuses. */
      savePreferences: async (preferences: Session['preferences']) => {
        client.setQueryData<Known>(SESSION, (now) => (now && !isLocked(now) ? { ...now, preferences } : now));
        try {
          await api(nothing, '/auth/preferences', { method: 'PUT', body: preferences });
        } catch (error) {
          await client.invalidateQueries({ queryKey: SESSION });
          throw error;
        }
      },
      refresh: () => client.invalidateQueries({ queryKey: SESSION }),
    };
  }, [client]);
}
