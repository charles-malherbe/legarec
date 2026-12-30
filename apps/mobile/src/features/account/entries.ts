import { siteAddress, VAULT_ENTRIES_MAX, vaultEntryBody, type VaultEntry, type VaultEntryBody, type VaultKind } from '@legarec/contracts';
import { ApiError } from '../../lib/client';
import { issuesOf } from '../cases/shared';
import { OFFLINE } from './password';

export type Typed = VaultEntryBody & { kind: VaultKind };
export const EMPTY: Typed = { kind: 'LOGIN', name: '', site: '', login: '', password: '', note: '', totp: '' };
/** A password left in sight is hidden again after this long, as on the web portal. */
export const HIDDEN_AFTER_MS = 30_000;
export const GONE = 'Cet élément n’existe plus.';

const plain = (value: string) => value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
export const hostOf = (site: string) => (URL.canParse(site) ? new URL(site).hostname.replace(/^www\./u, '') : '');
/** Found by its name, its address or its login, without the accents: the phone alone looks, nothing of it goes to the server. */
export const foundIn = (items: VaultEntry[], query: string) => {
  const wanted = plain(query.trim());
  return items.filter(({ name, site, login }) => plain(`${name} ${site} ${login}`).includes(wanted));
};
/** What was typed, ready to be kept, or what to correct under each field. */
export function checkedEntry(typed: Typed): { body: VaultEntryBody; errors?: undefined } | { body?: undefined; errors: Record<string, string | undefined> } {
  // A note holds nothing of what was typed before its kind was chosen.
  const kept =
    typed.kind === 'NOTE'
      ? { ...typed, site: '', login: '', password: '', totp: '' }
      : { ...typed, site: siteAddress(typed.site), totp: typed.kind === 'LOGIN' ? typed.totp : '' };
  const parsed = vaultEntryBody.safeParse(kept);
  return parsed.success ? { body: parsed.data } : { errors: issuesOf(parsed.error) };
}
/** Why nothing was opened nor kept, in the words of the web portal. */
export function vaultFailure(error: unknown): string {
  if (error instanceof ApiError && error.code === 'VAULT_FULL') return `Votre coffre est plein : ${VAULT_ENTRIES_MAX} éléments au plus.`;
  return error instanceof ApiError && error.status === 404 ? GONE : OFFLINE;
}
/**
 * Opens a password. An answer lost by the network is never given twice: its repeat, sent with the same key, is refused once
 * (409), then asked for anew.
 */
export async function opened<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) return ask();
    throw error;
  }
}
