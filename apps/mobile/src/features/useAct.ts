import { useCallback, useState } from 'react';
import { ApiError } from '../lib/client';
import { failureText, useToast } from '../ui/feedback';

/** As in a window, without telling to close it. */
const failure = (error: unknown) =>
  error instanceof ApiError && error.status === 409 ? 'Rien n’a été enregistré : ce contenu a changé entre-temps.' : failureText(error);

/**
 * Makes at once a change that can be undone, without a window: what was done is said with « Annuler », and what failed is
 * said too. Never for what leaves for someone else: that is confirmed first.
 */
export function useAct() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const act = useCallback(
    async (run: () => Promise<unknown>, message?: string, undo?: () => Promise<unknown>): Promise<boolean> => {
      setBusy(true);
      try {
        await run();
      } catch (error) {
        toast({ tone: 'danger', message: failure(error) });
        return false;
      } finally {
        setBusy(false);
      }
      const again = () => void undo?.().catch((error: unknown) => toast({ tone: 'danger', message: failure(error) }));
      if (message) toast({ message, undo: undo && again });
      return true;
    },
    [toast],
  );
  return { act, busy };
}
