import { shellData } from '@legarec/contracts';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { z } from 'zod';
import { api } from './api';
import { ApiError } from './client';

export const useApi = <T extends z.ZodType>(schema: T, path: string, options: { enabled?: boolean; refetchInterval?: number } = {}) =>
  useQuery({ queryKey: [path], queryFn: ({ signal }) => api(schema, path, { signal }), ...options });

const SHELL_EVERY_MS = 60_000;
/**
 * The counters of the menu and the bell. `live`: read again every minute while the application is in front, by one screen
 * alone, the bar that is always there. As on the web portal, it is not an action of the person: it keeps no session open.
 */
export function useShell({ live = false } = {}) {
  const client = useQueryClient();
  return useQuery({
    queryKey: ['/shell'],
    queryFn: ({ signal }) => api(shellData, '/shell', { signal, background: client.getQueryData(['/shell']) !== undefined }),
    refetchInterval: live && SHELL_EVERY_MS,
  });
}

/** A long list, read page by page as it is scrolled. What was typed goes in the body, never in the address. */
export function usePages<T extends z.ZodType<{ items: unknown[]; total: number }>>(schema: T, path: string, filters: Record<string, string>, query: string) {
  return useInfiniteQuery({
    queryKey: [path, filters, query],
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      api(schema, `${path}?${new URLSearchParams({ ...filters, page: String(pageParam), size: String(PAGE) }).toString()}`, {
        method: 'POST',
        body: { query },
        signal,
      }),
    getNextPageParam: (last, pages) => (pages.length * PAGE < last.total && last.items.length > 0 ? pages.length + 1 : undefined),
    placeholderData: (previous) => previous,
  });
}
const PAGE = 25;

/** Makes a change, then reads again every list that could show it. Rejects when it was not made. */
export function useChange() {
  const queries = useQueryClient();
  return useCallback(
    async <T extends z.ZodType = z.ZodUndefined>(
      path: string,
      options: { method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown; file?: { bytes: Uint8Array; type: string }; schema?: T } = {},
    ): Promise<z.infer<T>> => {
      let changed = true;
      try {
        return await api((options.schema ?? z.undefined()) as T, path, { method: options.method ?? 'POST', body: options.body, file: options.file });
      } catch (error) {
        // Refused because something has changed: what is shown is out of date. Any other failure leaves it alone.
        if (!(error instanceof ApiError) || error.status !== 409) changed = false;
        throw error;
      } finally {
        if (changed) await queries.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== 'session' });
      }
    },
    [queries],
  );
}
