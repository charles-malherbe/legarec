import * as Vault from 'expo-secure-store';

/**
 * « Empreinte ou visage »: the unlock code of the person, kept by the vault of the phone (Android Keystore) and given back
 * only to their finger or their face. Nothing else is kept there: neither a password nor the session. The API stays the
 * judge of the code. One phone holds one session, hence one code: it goes with that session.
 */
const KEY = 'legarec.unlock';
const guarded = { requireAuthentication: true, authenticationPrompt: 'Déverrouiller Legarec', keychainService: 'legarec-unlock' };
/** Says that a code is kept, without asking for the finger. */
const MARK = 'legarec.unlock.set';

export function available(): boolean {
  try {
    return Vault.canUseBiometricAuthentication();
  } catch {
    return false;
  }
}
export const enabled = async (): Promise<boolean> => available() && (await Vault.getItemAsync(MARK).catch(() => null)) === '1';
/** Asks for the finger once, to seal the code. False when the person gave up. */
export async function keep(code: string): Promise<boolean> {
  try {
    await Vault.setItemAsync(KEY, code, guarded);
    await Vault.setItemAsync(MARK, '1');
    return true;
  } catch {
    await forget();
    return false;
  }
}
export async function forget(): Promise<void> {
  await Promise.allSettled([Vault.deleteItemAsync(MARK), Vault.deleteItemAsync(KEY, guarded)]);
}
/**
 * The code, once the finger or the face is recognised; null when the person gave up. A finger added to the phone since
 * destroys the key: the code can no longer be read, and is typed again.
 */
export async function read(): Promise<string | null> {
  let code: string | null;
  try {
    code = await Vault.getItemAsync(KEY, guarded);
  } catch {
    return null;
  }
  if (code === null) await forget();
  return code;
}
