import { todayInParis } from '@legarec/contracts';
import { createContext, useContext, useEffect, useState } from 'react';
import { useChange } from '../../app/data';
import { isLocked, useSession } from '../../app/session';
import { bankDemo, changeDemo, creditsOf, settleDemo } from './bankExamples';
import type { ProposalsView } from './InvoiceProposals';

type Change = ReturnType<typeof useChange>;
/** The demonstration of Comptabilité › Banque: what replaces the API for its changes; null on the real account. */
export const BankDemoChange = createContext<Change | null>(null);
/** `useChange` of the section « Banque »: in the demonstration, the examples change on the screen and nothing is sent. */
export function useBankChange(): Change {
  const real = useChange();
  return useContext(BankDemoChange) ?? real;
}

/** « Annuler » until then, as for a real credit. */
const APPLIED_AFTER_MS = 60_000;

export function useBankDemo() {
  const { data } = useSession();
  const by = data && !isLocked(data) ? `${data.firstName} ${data.lastName}` : 'Vous';
  const [state, setState] = useState(() => bankDemo(todayInParis(), new Date().toISOString()));
  const waiting = state.transactions.some((item) => item.status === 'PENDING');
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setState((before) => settleDemo(before, new Date().toISOString())), 5_000);
    return () => clearInterval(timer);
  }, [waiting]);
  const change = ((path: string, { body }: { body?: unknown } = {}) => {
    const now = new Date();
    const applyAfter = new Date(now.getTime() + APPLIED_AFTER_MS).toISOString();
    const made = { path, body: (body ?? {}) as Record<string, unknown>, today: todayInParis(), now: now.toISOString(), applyAfter, by };
    setState((before) => changeDemo(before, made));
    return Promise.resolve({ applyAfter, queued: true });
  }) as unknown as Change;
  const proposals: ProposalsView = {
    data: { matching: 'PROPOSALS', tolerance: 500, credits: creditsOf(state.transactions, state.rejected) },
    error: null,
    isPending: false,
    refetch: () => undefined,
  };
  return { state, change, proposals };
}
