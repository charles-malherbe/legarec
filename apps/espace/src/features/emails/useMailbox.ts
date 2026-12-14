import { mailboxData } from '@legarec/contracts';
import { useEffect, useState } from 'react';
import { useApi } from '../../app/data';
import { DRAFT_WAIT_MS, settled } from './mailbox';

/**
 * The mailbox (`GET /emails`), read again every 4 seconds while a draft asked to the assistant is being written, for
 * `DRAFT_WAIT_MS` at most (the worker may be stopped).
 */
export function useMailbox() {
  /** The message whose draft was asked to the assistant. */
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const mailbox = useApi(mailboxData, '/emails', {
    refetchInterval: (query) => (awaiting && !settled(query.state.data?.threads.find((item) => item.id === awaiting)) ? 4_000 : false),
  });
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setTimeout(() => setAwaiting((current) => (current === awaiting ? null : current)), DRAFT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [awaiting]);
  const threads = mailbox.data?.threads;
  return {
    ...mailbox,
    /** The draft of the assistant is asked for this message and not written yet. */
    drafting: (id: string) => awaiting === id && !settled(threads?.find((item) => item.id === id)),
    awaitDraft: setAwaiting,
  };
}
