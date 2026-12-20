import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

/**
 * Shows the address people know (20/12/2026): `/debiteurs/<SIRET>`, `/creanciers/<SIREN>`. The links keep the identifier,
 * which opens the page as before; once read, the address is replaced, without a step back nor a blank page. `known`:
 * what follows the list in the address, none while it is not read; `read`: what the API said at the address asked.
 */
export function useKnownAddress(asked: string | undefined, known: string | undefined, read: { path: (key: string) => string; data: unknown }) {
  const client = useQueryClient();
  const navigate = useNavigate();
  const { pathname, search, hash, state } = useLocation();
  const { path, data } = read;
  useEffect(() => {
    if (!asked || !known || asked === known) return;
    client.setQueryData([path(known)], data);
    const parts = pathname.split('/').map((part) => (part === asked ? known : part));
    void navigate({ pathname: parts.join('/'), search, hash }, { replace: true, state, preventScrollReset: true });
  });
}
