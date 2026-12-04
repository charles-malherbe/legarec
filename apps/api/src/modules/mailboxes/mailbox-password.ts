import type { Binding } from '../../platform/crypto/keyring';

/** The password of a mailbox opens only on its own line, under MAILBOX_SECRETS_KEY. */
export const passwordBinding = (mailboxId: string): Binding => ({ table: 'mailboxes', id: mailboxId, column: 'password_cipher' });
