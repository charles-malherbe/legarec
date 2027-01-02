import { partnerSession, type PartnerSession } from '@legarec/contracts';
import { api, ApiError, download, finishSignOut, onSessionChanged, onSessionLost, tellSessionChanged } from '@legarec/platform';
import { useApercuPdf, useToast } from '@legarec/ui';
import { useQuery, useQueryClient, type Query } from '@tanstack/react-query';
import { createContext, use, useEffect, useRef, useState } from 'react';
import { z } from 'zod';

export const SESSION_KEY = ['session'];
const everythingElse = { predicate: ({ queryKey }: Query) => queryKey[0] !== SESSION_KEY[0] };

export function useApi<T extends z.ZodType>(schema: T, path: string) {
  return useQuery({ queryKey: [path], queryFn: () => api(schema, path) });
}
/** A file given by the API: a PDF or an image is read first, then saved under the neutral name it gives, anything else saved at once; a failure is told, never thrown. */
export function useDownload() {
  const toast = useToast();
  const show = useApercuPdf();
  return async (path: string) => {
    try {
      const { blob, name } = await download(path);
      show({ blob, name, title: name });
    } catch {
      toast({ message: 'Le téléchargement n’a pas abouti. Réessayez dans un instant.', tone: 'danger' });
    }
  };
}
/**
 * A PDF the worker writes (« Relevé »): asked, then read once ready (a few seconds at most), then shown over the page,
 * where « Télécharger » saves it under the name the API gives (30/12/2026). `title`: what the window says. `pending`: what is being prepared, to show its button as loading. A failure is told, never thrown.
 */
export function usePreparedPdf() {
  const toast = useToast();
  const show = useApercuPdf();
  const [pending, setPending] = useState<string | null>(null);
  const codeOf = (error: unknown) => (error instanceof ApiError ? (error.body as { code?: string } | undefined)?.code : undefined);
  const prepare = async (title: string, key: string, ask: string, body: unknown, fileOf: (id: string) => string) => {
    setPending(key);
    try {
      const { id } = await api(z.object({ id: z.string() }), ask, { method: 'POST', body });
      for (let attempt = 0; attempt < 60; attempt += 1) {
        try {
          const { blob, name } = await download(fileOf(id));
          show({ blob, name, title });
          return;
        } catch (error) {
          if (codeOf(error) !== 'NOT_READY') throw error;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }
      }
      toast({ message: 'Le PDF n’est pas prêt. Réessayez dans un instant.', tone: 'danger' });
    } catch {
      toast({ message: 'Le PDF n’a pas pu être préparé. Réessayez dans un instant.', tone: 'danger' });
    } finally {
      setPending(null);
    }
  };
  return { prepare, pending };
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
    queryFn: async (): Promise<PartnerSession | null> => {
      const before = client.getQueryData<PartnerSession | null>(SESSION_KEY);
      if (!(await finishSignOut())) return null;
      try {
        const now = await api(partnerSession, '/auth/session');
        // Someone else signed in from another tab: nothing of what the former one was shown stays.
        if (before && before.userId !== now.userId) void client.resetQueries(everythingElse);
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
/** Follows the end of the session, however it came: the screen goes back to the sign-in, and keeps nothing. */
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

/** The theme and the display, kept in the profile: shown at once, then saved. */
export function useSaveDisplay() {
  const client = useQueryClient();
  return async (chosen: Pick<PartnerSession['preferences'], 'theme' | 'display'>) => {
    const current = client.getQueryData<PartnerSession | null>(SESSION_KEY);
    if (!current) return;
    client.setQueryData(SESSION_KEY, { ...current, preferences: { ...chosen, displayChosen: true } });
    await api(z.undefined(), '/auth/preferences', { method: 'PUT', body: chosen });
  };
}

/** Whoever the screen was opened for, until it is closed: never the gap between two sessions. */
export const CurrentPartner = createContext<PartnerSession | null>(null);
export function usePartner(): PartnerSession {
  const partner = use(CurrentPartner);
  if (!partner) throw new Error('No session');
  return partner;
}
