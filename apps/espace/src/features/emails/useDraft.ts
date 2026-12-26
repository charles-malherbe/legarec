import { useDebouncedValue } from '@legarec/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { z } from 'zod';
import { api } from '../../app/api';

export const draftSaved = z.object({ id: z.string() });
export interface DraftText {
  to: string;
  subject: string;
  text: string;
  caseId: string | null;
  creditorId: string | null;
}
/** Kept this long after the last key. */
export const AUTOSAVE_MS = 2_000;
const clock = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

/**
 * A new message kept by itself in « Brouillons » while it is written (26/12/2026): a page left, a window closed or a session
 * locked loses nothing. One saving at a time, in the order of the changes; nothing is kept once `stop` was called, so that
 * a message sent never comes back as a draft. Without `on` (a document of the billing joined), nothing is kept.
 */
export function useDraft(on: boolean, initialId: string | undefined, current: DraftText) {
  const client = useQueryClient();
  const print = JSON.stringify(current);
  const [settled] = useDebouncedValue(print, AUTOSAVE_MS);
  const [state, setState] = useState<{ at: string | null; failed: boolean }>({ at: null, failed: false });
  const kept = useRef({ id: initialId, print, first: print, stopped: false, chain: Promise.resolve() });
  const latest = useRef(print);
  useEffect(() => {
    latest.current = print;
  }, [print]);

  /** Written once the savings before it are done; true once what is written is kept. */
  const save = (next: string): Promise<boolean> => {
    const line = kept.current;
    const turn = line.chain.then(async () => {
      if (line.stopped || next === line.print) return true;
      const values = JSON.parse(next) as DraftText;
      // Nothing written yet: an address alone is not a message.
      if (!line.id && !values.subject.trim() && !values.text.trim()) return true;
      try {
        const { id } = await api(draftSaved, '/emails/drafts', { method: 'POST', body: { ...(line.id ? { id: line.id } : {}), ...values } });
        line.id = id;
        line.print = next;
        setState({ at: clock.format(new Date()), failed: false });
        return true;
      } catch {
        setState((before) => ({ ...before, failed: true }));
        return false;
      }
    });
    line.chain = turn.then(() => undefined);
    return turn;
  };
  useEffect(() => {
    if (on) void save(settled);
    // The text at rest alone asks for a saving.
     
  }, [on, settled]);
  // Another page opened before the text was at rest.
  useEffect(
    () => () => {
      if (on) void save(latest.current).then(() => client.invalidateQueries({ queryKey: ['/emails'] }));
    },
    // Once, when the form is left.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  return {
    ...state,
    save: () => save(print),
    /** Nothing more is kept; gives the draft there is, once the saving under way is done. */
    stop: async () => {
      kept.current.stopped = true;
      await kept.current.chain;
      return kept.current.id;
    },
    resume: () => {
      kept.current.stopped = false;
    },
    /** What the form held when it was opened. */
    first: () => JSON.parse(kept.current.first) as DraftText,
  };
}
