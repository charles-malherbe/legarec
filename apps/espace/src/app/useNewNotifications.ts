import type { Notification } from '@legarec/contracts';
import { useToast } from '@legarec/ui';
import { useEffect, useEffectEvent, useRef } from 'react';

/** Beyond these, one message says how many there are. */
const SHOWN = 3;

/**
 * The notifications received while the application is open, as messages (11/12/2026): those of the first answer were
 * already there, the next ones are said once each. Read elsewhere in the meantime, one says nothing.
 */
export function useNewNotifications(items: Notification[] | undefined, open: (item: Notification | undefined) => void) {
  const toast = useToast();
  const seen = useRef<Set<string> | null>(null);
  const tell = useEffectEvent((fresh: Notification[]) => {
    if (fresh.length > SHOWN) {
      toast({ message: `${fresh.length} nouvelles notifications.`, tone: 'info', action: { label: 'Ouvrir', run: () => open(undefined) } });
      return;
    }
    for (const item of fresh) toast({ message: item.text, tone: 'info', action: { label: 'Ouvrir', run: () => open(item) } });
  });
  useEffect(() => {
    if (!items) return;
    const known = seen.current;
    seen.current = new Set([...(known ?? []), ...items.map((item) => item.id)]);
    if (!known) return;
    const fresh = items.filter((item) => item.unread && !known.has(item.id));
    if (fresh.length > 0) tell(fresh);
  }, [items]);
}
