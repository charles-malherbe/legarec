import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from './api';

export const useApi = <T extends z.ZodType>(schema: T, path: string, options: { enabled?: boolean } = {}) =>
  useQuery({ queryKey: [path], queryFn: ({ signal }) => api(schema, path, { signal }), ...options });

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
