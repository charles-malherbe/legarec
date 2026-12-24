import { mailboxData, mailboxRefreshed } from '@legarec/contracts';
import { useEffect, useState } from 'react';
import { useApi, useChange } from '../../lib/data';
import { useToast } from '../../ui/feedback';

/** How long « Relever » waits for the worker, then for the other mailboxes once this one is read. */
const WAIT_MS = 45_000;
const LAST_MS = 2_000;

/** The mailbox. « Relever » asks for the mailboxes to be read at once, then reads the page again until their time changes. */
export function useMailbox() {
  const change = useChange();
  const toast = useToast();
  /** When the mailbox had last been read before it was asked. */
  const [asked, setAsked] = useState<{ before: string | null } | null>(null);
  const [collecting, setCollecting] = useState(false);
  const mailbox = useApi(mailboxData, '/emails', { refetchInterval: asked ? 2_000 : 0 });
  const { refetch } = mailbox;
  const syncedAt = mailbox.data?.syncedAt ?? null;
  useEffect(() => {
    if (!asked) return;
    const done = syncedAt !== asked.before;
    const timer = setTimeout(
      () => {
        setAsked(null);
        setCollecting(false);
        if (done) {
          void refetch();
          toast({ message: 'E-mails relevés.' });
        } else if (asked.before === null) toast({ message: 'Relève demandée : les nouveaux messages arrivent dans quelques instants.' });
        else toast({ message: 'La messagerie n’a pas encore répondu. Elle est aussi relevée toutes les 5 minutes.', tone: 'danger' });
      },
      done ? LAST_MS : WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [asked, syncedAt, refetch, toast]);
  const collect = async () => {
    setCollecting(true);
    try {
      const { queued } = await change('/emails/refresh', { schema: mailboxRefreshed });
      if (queued) return setAsked({ before: syncedAt });
      toast({ message: 'Les e-mails viennent d’être relevés.' });
    } catch {
      toast({ message: 'La relève n’a pas pu être demandée. Réessayez dans un instant.', tone: 'danger' });
    }
    setCollecting(false);
  };
  return { ...mailbox, collect, collecting };
}
