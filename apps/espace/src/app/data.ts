import { useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { api, ApiError } from './api';

/**
 * Reads from the API; `refetchInterval` asks again while the page is in front (never in the background), or, as a
 * function of what was read last, until it has what it waits for (false: no more).
 */
export function useApi<T extends z.ZodType>(
  schema: T,
  path: string,
  options: { enabled?: boolean; refetchInterval?: number | ((query: { state: { data?: z.infer<T> | undefined } }) => number | false) } = {},
) {
  return useQuery({ queryKey: [path], queryFn: () => api(schema, path), ...options });
}

/** Runs a change on the API, then refreshes every list that could show it. */
export function useChange() {
  const client = useQueryClient();
  return async <T extends z.ZodType = z.ZodUndefined>(
    path: string,
    options: { method?: 'POST' | 'PUT' | 'DELETE'; body?: unknown; schema?: T } = {},
  ): Promise<z.infer<T>> => {
    let changed = true;
    try {
      return await api((options.schema ?? z.undefined()) as T, path, { method: options.method ?? 'POST', body: options.body });
    } catch (error) {
      // Refused because something has changed: what is shown is out of date, the rest is left alone.
      if (!(error instanceof ApiError) || error.status !== 409) changed = false;
      throw error;
    } finally {
      if (changed) await client.invalidateQueries();
    }
  };
}
