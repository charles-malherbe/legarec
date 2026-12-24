import { ROLE_LABELS, personName } from '@legarec/contracts';
import { ACCOUNTS, DEMO_PASSWORD } from '../../../espace/src/mocks/accounts';
import { handlers } from '../../../espace/src/mocks/handlers';
import { setAccount, state } from '../../../espace/src/mocks/state';
import { answer, type HttpHandler } from './msw';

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

/** Read by `client` as an answer of the network: its status, its headers and its text. */
export const demoFetch = async (path: string, init: { method: string; headers?: Record<string, string>; body?: string }) =>
  (await answer(handlers as unknown as HttpHandler[], `/api${path}`, init)) as unknown as Response;
