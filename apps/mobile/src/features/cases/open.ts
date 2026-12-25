import type { CaseListItem, caseList } from '@legarec/contracts';
import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import type { z } from 'zod';

/** Called from a list: its case opens, then the phone dials. Never through the address, which a link could write. */
let calling: string | null = null;
export const openCase = (id: string, { call = false } = {}) => {
  calling = call ? id : null;
  router.push({ pathname: '/debiteurs/[id]', params: { id } });
};
/** Asked once: whatever the answer, nothing is left to dial. */
export const takeCall = (id: string) => {
  const asked = calling === id;
  calling = null;
  return asked;
};

/**
 * What the list of debtors, already read, says of a case: shown while the rest is asked for. The case itself is never
 * asked for before it is opened: the server notes who consults it.
 */
export function knownCase(client: QueryClient, id: string): CaseListItem | undefined {
  for (const [, list] of client.getQueriesData<InfiniteData<z.infer<typeof caseList>>>({ queryKey: ['/cases/search'] })) {
    const found = list?.pages.flatMap((page) => page.items).find((item) => item.id === id);
    if (found) return found;
  }
  return undefined;
}
