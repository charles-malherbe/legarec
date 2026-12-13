import type { EmailCheckVerdict } from '@legarec/contracts';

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
