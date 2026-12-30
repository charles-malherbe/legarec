import { z } from 'zod';
import { atMost, NAME_MAX } from './limits';
import { readTotp } from './totp';

/** « Coffre » of Mon compte (24/12/2026): what a member of the team must keep, sign-ins, codes and notes, theirs alone. */
export const VAULT_ENTRIES_MAX = 300;
const SITE_MAX = 500;
const LOGIN_MAX = 254;
const SECRET_MAX = 500;
const TOTP_MAX = 500;
// Four bytes a character at most, six in JSON: the encrypted value stays under the 16 384 bytes the table takes.
const NOTE_MAX = 2000;

/** What an entry is (26/12/2026): a site and its password, a code on its own, or a text. */
export const VAULT_KINDS = ['LOGIN', 'CODE', 'NOTE'] as const;
export type VaultKind = (typeof VAULT_KINDS)[number];
/** The words of each kind, the same on the web, on the computer and on the phone. */
export const VAULT_WORDS: Record<VaultKind, { one: string; many: string; hint: string; example: string; login: string; password: string }> = {
  LOGIN: {
    one: 'Site ou logiciel',
    many: 'Sites et logiciels',
    hint: 'Adresse, identifiant et mot de passe',
    example: 'Impôts, Infogreffe…',
    login: 'Identifiant',
    password: 'Mot de passe',
  },
  CODE: {
    one: 'Code ou licence',
    many: 'Codes et licences',
    hint: 'Code d’accès, Wi-Fi, clé de licence',
    example: 'Wi-Fi du cabinet, alarme…',
    login: 'Numéro',
    password: 'Code',
  },
  NOTE: {
    one: 'Note importante',
    many: 'Notes',
    hint: 'Un texte à garder pour vous',
    example: 'Contact d’urgence, codes de secours…',
    login: 'Identifiant',
    password: 'Mot de passe',
  },
};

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

/** A line of the list: never the password, the key of the codes nor the note. */
export const vaultEntry = z.object({
  id: z.string(),
  // Absent from an API older than the application installed on a computer: all it holds are sign-ins.
  kind: z.enum(VAULT_KINDS).default('LOGIN'),
  name: z.string(),
  site: z.string(),
  login: z.string(),
  /** A site whose codes of double authentication are kept here too (30/12/2026). */
  twoFactor: z.boolean().default(false),
  updatedOn: z.string(),
});
export type VaultEntry = z.infer<typeof vaultEntry>;
export const vaultEntries = z.object({ items: z.array(vaultEntry) });
/** Given after a proof of identity, one entry at a time, and noted in the audit log. */
export const vaultSecret = z.object({ password: z.string(), note: z.string(), totp: z.string().default('') });
export type VaultSecretValue = z.infer<typeof vaultSecret>;

export const vaultEntryBody = z
  .object({
    // Left out by an application installed before the kinds: the entry keeps its own, a new one is a sign-in.
    kind: z.enum(VAULT_KINDS).optional(),
    name: z.string().trim().min(1, { error: 'Donnez un nom, par exemple celui du site.' }).max(NAME_MAX, atMost(NAME_MAX)),
    site: z
      .string()
      .trim()
      .max(SITE_MAX, atMost(SITE_MAX))
      .refine((value) => value === '' || isSite(value), { error: 'Cette adresse n’est pas valide. Exemple : www.impots.gouv.fr' }),
    login: z.string().trim().max(LOGIN_MAX, atMost(LOGIN_MAX)),
    // Kept as typed: a space may be part of it.
    password: z.string().max(SECRET_MAX, atMost(SECRET_MAX)),
    note: z.string().trim().max(NOTE_MAX, atMost(NOTE_MAX)),
    // Left out by an application that does not know it: the entry keeps its own. Only a site has one.
    totp: z
      .string()
      .trim()
      .max(TOTP_MAX, atMost(TOTP_MAX))
      .refine((value) => value === '' || readTotp(value) !== null, {
        error: 'Cette clé n’est pas valide. Collez celle que le site affiche à côté du QR code, pas le code à 6 chiffres.',
      })
      .optional(),
  })
  .superRefine(({ kind, password, note }, context) => {
    if (kind === 'NOTE') {
      if (!note) context.addIssue({ code: 'custom', path: ['note'], message: 'Écrivez la note.' });
    } else if (!password)
      context.addIssue({ code: 'custom', path: ['password'], message: kind === 'CODE' ? 'Saisissez le code.' : 'Saisissez le mot de passe.' });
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
