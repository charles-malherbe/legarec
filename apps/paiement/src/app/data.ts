import { debtorSession, type DebtorSession } from '@legarec/contracts';
import { api, ApiError, finishSignOut, onSessionChanged, onSessionLost, tellSessionChanged } from '@legarec/platform';
import { useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { z } from 'zod';

export const SESSION_KEY = ['session'];
export const LOGOUT = '/debtor/logout';
const everythingElse = { predicate: ({ queryKey }: Query) => queryKey[0] !== SESSION_KEY[0] };

/** Who the screen is open for: their cases, the same for one debtor whatever the tab, never shown. */
export const debtorKey = (session: DebtorSession) => session.cases.map((item) => item.id).join(' ');

export function useApi<T extends z.ZodType>(schema: T, path: string) {
  return useQuery({ queryKey: [path], queryFn: () => api(schema, path) });
}
/** Runs a change on the API, then refreshes what could show it. */
export function useChange() {
  const client = useQueryClient();
  return async <T extends z.ZodType = z.ZodUndefined>(
    path: string,
    options: { method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown; schema?: T } = {},
  ): Promise<z.infer<T>> => {
    const result = await api((options.schema ?? z.undefined()) as T, path, { method: options.method ?? 'POST', body: options.body });
    await client.invalidateQueries();
    return result;
  };
}
export function useSession() {
  const client = useQueryClient();
  return useQuery({
    queryKey: SESSION_KEY,
    queryFn: async (): Promise<DebtorSession | null> => {
      const before = client.getQueryData<DebtorSession | null>(SESSION_KEY);
      // A former exit that the API did not receive: nobody is shown until it is.
      if (!(await finishSignOut(LOGOUT))) return null;
      try {
        const now = await api(debtorSession, '/debtor/session');
        // Someone else signed in from another tab: nothing of what the former one was shown stays.
        if (before && debtorKey(before) !== debtorKey(now)) void client.resetQueries(everythingElse);
        return now;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: Infinity,
    // Without any answer yet, it is asked again until there is one: the page « Le service ne répond pas » goes by itself
    // (14/12/2026), as in the espace.
    refetchInterval: (query) => (query.state.status === 'error' && query.state.data === undefined ? 10_000 : false),
  });
}
export function useDebtor(): DebtorSession {
  const { data } = useSession();
  if (!data) throw new Error('No session');
  return data;
}

/** Follows the end of the session, however it came: the screen goes back to the access page, and keeps nothing. */
export function useSessionEnd() {
  const client = useQueryClient();
  const { data } = useSession();
  const known = useRef(false);
  useEffect(() => onSessionLost(() => void client.invalidateQueries({ queryKey: SESSION_KEY })), [client]);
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
    if (data === null) {
      client.removeQueries(everythingElse);
      if (known.current) tellSessionChanged();
    }
    known.current = !!data;
  }, [client, data]);
}
