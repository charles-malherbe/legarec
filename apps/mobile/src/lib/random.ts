import { digest, getRandomValues } from 'expo-crypto';

/** What a browser has and a phone does not, under the names `generatePassword` and `totpCode` of the contracts ask for: those of the system. */
globalThis.crypto ??= {} as Crypto;
globalThis.crypto.getRandomValues ??= getRandomValues as Crypto['getRandomValues'];
if (!globalThis.crypto.subtle) Object.defineProperty(globalThis.crypto, 'subtle', { value: { digest } });
