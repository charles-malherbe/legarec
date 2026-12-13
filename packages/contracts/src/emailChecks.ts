import { z } from 'zod';

/**
 * What Hunter.io said of an e-mail address (request of the user, 13/12/2026): VALID it exists; INVALID it does not, and the
 * address is set aside as after a bounce; DISPOSABLE a throwaway mailbox; RISKY nothing confirms it (a server that accepts
 * any address, a webmail Hunter.io does not look into); UNKNOWN Hunter.io could not tell, or may not.
 */
export const emailCheckVerdict = z.enum(['VALID', 'INVALID', 'RISKY', 'DISPOSABLE', 'UNKNOWN']);
export type EmailCheckVerdict = z.infer<typeof emailCheckVerdict>;
/** What the page of a case says of a checked address: « Adresse vérifiée » with its day, written by the screen. */
export const EMAIL_CHECK_LABELS: Record<EmailCheckVerdict, string> = {
  VALID: 'Adresse vérifiée',
  INVALID: 'Adresse invalide',
  DISPOSABLE: 'Adresse jetable',
  RISKY: 'Non confirmée',
  UNKNOWN: 'Non confirmée',
};

/** What Hunter.io answers, by its own words, and what the simulation adds: still under way (202), credits spent (429). */
export type SimulatedHunterAnswer = 'valid' | 'invalid' | 'disposable' | 'webmail' | 'accept_all' | 'unknown' | 'claimed' | 'pending' | 'quota';

/** Mailboxes of the big providers, where Hunter.io says `webmail`. */
const WEBMAILS = new Set([
  'gmail.com',
  'hotmail.com',
  'hotmail.fr',
  'outlook.com',
  'outlook.fr',
  'live.fr',
  'yahoo.com',
  'yahoo.fr',
  'icloud.com',
  'orange.fr',
  'wanadoo.fr',
  'free.fr',
  'laposte.net',
  'sfr.fr',
]);
/** Throwaway mailboxes. */
const THROWAWAY = new Set(['yopmail.com', 'yopmail.fr', 'mailinator.com', 'jetable.org', 'trashmail.com', 'guerrillamail.com']);

/**
 * Hunter.io as the tests, development and the simulations of the screens see it (13/12/2026): the answer is drawn from the
 * address itself, and nothing leaves. A word of the local part or of the name of the domain decides: « invalide » or
 * « inexistant » → invalid; « jetable » or a throwaway domain → disposable; « inconnu » → unknown; « tout » or « catchall »
 * → accept_all; « refus » → claimed (451); « attente » → still under way (202); « quota » → credits spent (429); a webmail →
 * webmail; anything else → valid.
 */
export function simulatedHunterAnswer(address: string): SimulatedHunterAnswer {
  const [local = '', domain = ''] = address.trim().toLowerCase().split('@');
  const name = domain.split('.')[0] ?? '';
  const has = (...words: string[]) => words.some((word) => local.includes(word) || name.includes(word));
  if (has('attente')) return 'pending';
  if (has('quota')) return 'quota';
  if (has('refus')) return 'claimed';
  if (has('invalide', 'inexistant')) return 'invalid';
  if (has('jetable') || THROWAWAY.has(domain)) return 'disposable';
  if (has('inconnu')) return 'unknown';
  if (has('catchall', 'tout')) return 'accept_all';
  if (WEBMAILS.has(domain)) return 'webmail';
  return 'valid';
}
