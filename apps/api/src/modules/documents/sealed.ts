import type { Binding } from '../../platform/crypto/keyring';

/** Where the original of a letter that carried the access code is bound (question 118): its line of `sealed_letters`. */
export const sealedBinding = (id: string): Binding => ({ table: 'sealed_letters', id, column: 'pdf_cipher' });
