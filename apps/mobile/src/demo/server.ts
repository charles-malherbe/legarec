import { ROLE_LABELS, personName } from '@legarec/contracts';
import { getResponse } from 'msw';
import { ACCOUNTS, DEMO_PASSWORD } from '../../../espace/src/mocks/accounts';
import { handlers } from '../../../espace/src/mocks/handlers';
import { setAccount, state } from '../../../espace/src/mocks/state';

/** The demonstration starts signed out, with the lock code of the web demonstration. */
setAccount('none');
for (const account of ACCOUNTS) state.unlockCodes.set(account.userId, '2580');

/** The routes that sign in with a second factor stay out: the demonstration is entered by one press. */
export const DEMO_ACCOUNTS = ACCOUNTS.filter((account) => !account.twoFactorEnabled).map((account) => ({
  identifier: account.login ?? account.email,
  password: DEMO_PASSWORD,
  name: personName(account.firstName, account.lastName),
  role: ROLE_LABELS[account.role],
}));

const BASE = 'https://demo.legarec.invalid';
export async function demoFetch(path: string, init: RequestInit): Promise<Response> {
  const response = await getResponse(handlers, new Request(`${BASE}/api${path}`, init), { baseUrl: BASE });
  return response ?? new Response('{"code":"NOT_FOUND"}', { status: 404 });
}
