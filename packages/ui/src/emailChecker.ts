import { emailCheck, type EmailCheck } from '@legarec/contracts';
import { api } from '@legarec/platform';

/**
 * Asks the API of a portal about an address just typed (19/12/2026), in the body of the request. Advice only: too many
 * requests, a breakdown or a session that ended give `null`, and the form goes on as if nothing had been asked.
 */
export const emailChecker =
  (path: string) =>
  (email: string): Promise<EmailCheck | null> =>
    api(emailCheck, path, { method: 'POST', body: { email } }).catch(() => null);
