import { getRandomValues } from 'expo-crypto';

/** The generator a browser has and a phone does not, under the name `generatePassword` of the contracts asks for: that of the system, fit for a password. */
globalThis.crypto ??= {} as Crypto;
globalThis.crypto.getRandomValues ??= getRandomValues as Crypto['getRandomValues'];
