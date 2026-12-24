import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { z } from 'zod';
import { api } from '../lib/api';

/** After this long without an answer, the screen stops asking again: the worker may be stopped. */
const WAIT_MS = 90_000;
const READ_AGAIN_MS = 2_000;
/** Reads what the assistant proposed; once asked for more (`watch`), reads again until one more try comes. */
export function useAttempts<T extends z.ZodType<{ attempts: number }>>(schema: T, path: string) {
  const [asked, setAsked] = useState<{ path: string; attempts: number; expired: boolean } | null>(null);
  const awaits = (attempts = 0) => asked !== null && asked.path === path && !asked.expired && attempts <= asked.attempts;
  const { data, error, refetch } = useQuery({
    queryKey: [path],
    // Asked by the screen itself while it waits: it does not keep the session open.
    queryFn: ({ signal }) => api(schema, path, { background: true, signal }),
    refetchInterval: (query) => (awaits((query.state.data as { attempts: number } | undefined)?.attempts) ? READ_AGAIN_MS : false),
  });
  const watch = (attempts: number) => {
    const mark = { path, attempts, expired: false };
    setAsked(mark);
    setTimeout(() => setAsked((current) => (current === mark ? { ...mark, expired: true } : current)), WAIT_MS);
  };
  return { data, error, refetch, waiting: awaits(data?.attempts), watch };
}
