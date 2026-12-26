import { mailboxFound } from '@legarec/contracts';
import { useDebouncedValue } from '@legarec/ui';
import { useQuery } from '@tanstack/react-query';
import type { z } from 'zod';
import { api } from '../../app/api';

export type Found = z.infer<typeof mailboxFound>;
/** The searches of the mailbox kept in memory: read again when an e-mail comes in. */
export const SEARCH_KEY = '/emails/search';
export const searchMailbox = (query: string, background = false): Promise<Found> =>
  api(mailboxFound, '/emails/search', { method: 'POST', body: { query }, background });

/**
 * The search of the page, in the whole mailbox (26/12/2026): asked to PostgreSQL a moment after the last key, from two
 * characters on. The page holds the 200 latest conversations only: until the answer comes, or without it, it filters those.
 */
export function useMailSearch(query: string) {
  const typed = query.trim();
  const [asked] = useDebouncedValue(typed, 250);
  const on = typed.length >= 2;
  const { data, isError, refetch } = useQuery({
    queryKey: [SEARCH_KEY, asked],
    queryFn: () => searchMailbox(asked),
    enabled: on && asked === typed,
  });
  const found = on && asked === typed ? data : undefined;
  const failed = on && asked === typed && isError && !data;
  return { found, failed, searching: on && !found && !failed, retry: () => void refetch() };
}
