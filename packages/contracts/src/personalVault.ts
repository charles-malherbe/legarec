import { z } from 'zod';
import { atMost, NAME_MAX } from './limits';

/** « Coffre » of Mon compte (24/12/2026): the sign-ins of the sites a member of the team uses, theirs alone. */
export const VAULT_ENTRIES_MAX = 300;
const SITE_MAX = 500;
const LOGIN_MAX = 254;
const SECRET_MAX = 500;
const NOTE_MAX = 1000;

/** An address of the web, and nothing that signs in inside it (`https://name:password@…`). */
const isSite = (value: string) => {
  if (!/^https?:\/\//u.test(value) || !URL.canParse(value)) return false;
  const { username, password, hostname } = new URL(value);
  return !username && !password && hostname.includes('.');
};
/** What someone types, « impots.gouv.fr », as the address it stands for. */
export const siteAddress = (typed: string) => {
  const value = typed.trim();
  return !value || /^[a-z][a-z\d+.-]*:\/\//iu.test(value) ? value : `https://${value}`;
};

/** A line of the list: never the password nor the note. */
export const vaultEntry = z.object({ id: z.string(), name: z.string(), site: z.string(), login: z.string(), updatedOn: z.string() });
export type VaultEntry = z.infer<typeof vaultEntry>;
export const vaultEntries = z.object({ items: z.array(vaultEntry) });
/** Given after a proof of identity, one entry at a time, and noted in the audit log. */
export const vaultSecret = z.object({ password: z.string(), note: z.string() });
export type VaultSecretValue = z.infer<typeof vaultSecret>;

export const vaultEntryBody = z.object({
  name: z.string().trim().min(1, { error: 'Donnez un nom, par exemple celui du site.' }).max(NAME_MAX, atMost(NAME_MAX)),
  site: z
    .string()
    .trim()
    .max(SITE_MAX, atMost(SITE_MAX))
    .refine((value) => value === '' || isSite(value), { error: 'Cette adresse n’est pas valide. Exemple : www.impots.gouv.fr' }),
  login: z.string().trim().max(LOGIN_MAX, atMost(LOGIN_MAX)),
  // Kept as typed: a space may be part of it.
  password: z.string().min(1, { error: 'Saisissez le mot de passe.' }).max(SECRET_MAX, atMost(SECRET_MAX)),
  note: z.string().trim().max(NOTE_MAX, atMost(NOTE_MAX)),
});
export type VaultEntryBody = z.infer<typeof vaultEntryBody>;

const SETS = ['abcdefghijkmnopqrstuvwxyz', 'ABCDEFGHJKLMNPQRSTUVWXYZ', '23456789', '!#$%&*+-=?@_'] as const;
/** A number below `below`, without the bias of a remainder. */
const draw = (below: number) => {
  const limit = Math.floor(256 / below) * below;
  const byte = new Uint8Array(1);
  do crypto.getRandomValues(byte);
  while (byte[0]! >= limit);
  return byte[0]! % below;
};
/** Twenty characters drawn by the browser, one of each kind at least; none that reads as another (`l`, `I`, `O`, `0`, `1`). */
export function generatePassword(length = 20): string {
  const all = SETS.join('');
  const drawn: string[] = SETS.map((set) => set[draw(set.length)]!);
  while (drawn.length < length) drawn.push(all[draw(all.length)]!);
  for (let at = drawn.length - 1; at > 0; at -= 1) {
    const other = draw(at + 1);
    [drawn[at], drawn[other]] = [drawn[other]!, drawn[at]!];
  }
  return drawn.join('');
}
