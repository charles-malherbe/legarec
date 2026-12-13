import type { EmailCheckVerdict } from '@legarec/contracts';
import type { Transaction } from '../../platform/database/database';
import type { EmailChecksSetup } from '../settings/services';

/** What the history of a case and the screens say of an address that Hunter.io set aside: neither the address nor a name. */
export const CHECK_REASON = 'Vérification Hunter.io';

/**
 * An address the application set aside after Hunter.io said it does not exist (13/12/2026): the reason and the day, as
 * `condemnation` gives them for a bounce; null for any other. Read for a coordinate marked invalid by the application and
 * not touched since.
 */
export function checkCondemnation(contact: { emailCheck: EmailCheckVerdict | null; emailCheckedAt: Date | null }): { reason: string; at: Date } | null {
  return contact.emailCheck === 'INVALID' && contact.emailCheckedAt ? { reason: CHECK_REASON, at: contact.emailCheckedAt } : null;
}

/**
 * Whether an address may be checked now (13/12/2026): outside production, always (simulated); in production, in
 * « Production » and with the key of Hunter.io in the vault (`app.hunter_ready`, for the team): never a verification that
 * would end without a call.
 */
export async function checksOpen(tx: Transaction, setup: EmailChecksSetup): Promise<boolean> {
  if (!setup.active) return false;
  if (!setup.real) return true;
  const [row] = await tx.$queryRaw<{ ready: boolean }[]>`SELECT app.hunter_ready() AS ready`;
  return row?.ready === true;
}
