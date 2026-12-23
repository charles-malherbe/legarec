import { mailboxData, mailboxRefreshed } from '@legarec/contracts';
import { useToast } from '@legarec/ui';
import { useEffect, useState } from 'react';
import { useApi, useChange } from '../../app/data';
import { DRAFT_WAIT_MS, settled, SYNC_LAST_MS, SYNC_WAIT_MS } from './mailbox';

/**
 * The mailbox (`GET /emails`), read again every 4 seconds while a draft asked to the assistant is being written, for
 * `DRAFT_WAIT_MS` at most (the worker may be stopped). « Actualiser » (23/12/2026) asks the worker to read the mailboxes at
 * once, then reads the page again until their time changes.
 */
export function useMailbox() {
  /** The message whose draft was asked to the assistant. */
  const [awaiting, setAwaiting] = useState<string | null>(null);
  const change = useChange();
  const toast = useToast();
  /** « Actualiser » was pressed: when the mailbox had last been read before it. */
  const [asked, setAsked] = useState<{ before: string | null } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const mailbox = useApi(mailboxData, '/emails', {
    refetchInterval: (query) => (asked ? 2_000 : awaiting && !settled(query.state.data?.threads.find((item) => item.id === awaiting)) ? 4_000 : false),
  });
  useEffect(() => {
    if (!awaiting) return;
    const timer = window.setTimeout(() => setAwaiting((current) => (current === awaiting ? null : current)), DRAFT_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [awaiting]);
  const { refetch } = mailbox;
  const syncedAt = mailbox.data?.syncedAt ?? null;
  useEffect(() => {
    if (!asked) return;
    const done = syncedAt !== asked.before;
    // The mailboxes are read one after the other: once this one is done, the others get a moment, then a last look.
    const timer = window.setTimeout(
      () => {
        setAsked(null);
        setRefreshing(false);
        if (done) {
          void refetch();
          toast({ message: 'E-mails relevés.' });
        } else if (asked.before === null) toast({ message: 'Relève demandée : les nouveaux messages arrivent dans quelques instants.' });
        else toast({ message: 'La messagerie n’a pas encore répondu. Elle est aussi relevée toutes les 5 minutes.', tone: 'danger' });
      },
      done ? SYNC_LAST_MS : SYNC_WAIT_MS,
    );
    return () => window.clearTimeout(timer);
  }, [asked, syncedAt, refetch, toast]);
  const refresh = async () => {
    setRefreshing(true);
    try {
      const { queued } = await change('/emails/refresh', { schema: mailboxRefreshed });
      if (queued) return setAsked({ before: syncedAt });
      // Asked by somebody a few seconds ago: what it brought is read.
      await refetch();
      toast({ message: 'Les e-mails viennent d’être relevés.' });
    } catch {
      toast({ message: 'La relève n’a pas pu être demandée. Réessayez dans un instant.', tone: 'danger' });
    }
    setRefreshing(false);
  };
  const threads = mailbox.data?.threads;
  return {
    ...mailbox,
    /** The draft of the assistant is asked for this message and not written yet. */
    drafting: (id: string) => awaiting === id && !settled(threads?.find((item) => item.id === id)),
    awaitDraft: setAwaiting,
    refresh,
    refreshing,
  };
}
