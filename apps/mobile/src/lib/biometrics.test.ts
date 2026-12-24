import { beforeEach, describe, expect, it, vi } from 'vitest';

const vault = vi.hoisted(() => ({ kept: new Map<string, string>(), able: true, refused: false }));
vi.mock('expo-secure-store', () => ({
  canUseBiometricAuthentication: () => vault.able,
  getItemAsync: (key: string, options?: { requireAuthentication?: boolean }) =>
    options?.requireAuthentication && vault.refused ? Promise.reject(new Error('cancelled')) : Promise.resolve(vault.kept.get(key) ?? null),
  setItemAsync: (key: string, value: string, options?: { requireAuthentication?: boolean }) =>
    options?.requireAuthentication && vault.refused ? Promise.reject(new Error('cancelled')) : Promise.resolve(void vault.kept.set(key, value)),
  deleteItemAsync: (key: string) => Promise.resolve(void vault.kept.delete(key)),
}));
const { enabled, forget, keep, read } = await import('./biometrics');

describe('fingerprint or face', () => {
  beforeEach(() => {
    vault.kept.clear();
    vault.able = true;
    vault.refused = false;
  });
  it('gives the code back, then forgets it', async () => {
    expect(await enabled()).toBe(false);
    expect(await keep('2580')).toBe(true);
    expect([await enabled(), await read()]).toEqual([true, '2580']);
    await forget();
    expect([await enabled(), vault.kept.size]).toEqual([false, 0]);
  });
  it('keeps nothing when the person gives up', async () => {
    vault.refused = true;
    expect(await keep('2580')).toBe(false);
    expect(vault.kept.size).toBe(0);
  });
  it('stays set when the finger is not recognised this time', async () => {
    await keep('2580');
    vault.refused = true;
    expect([await read(), await enabled()]).toEqual([null, true]);
  });
  it('forgets a code that a new finger has made unreadable', async () => {
    await keep('2580');
    vault.kept.delete('legarec.unlock');
    expect([await read(), await enabled()]).toEqual([null, false]);
  });
  it('is not offered by a phone without a finger or a face', async () => {
    await keep('2580');
    vault.able = false;
    expect(await enabled()).toBe(false);
  });
});
