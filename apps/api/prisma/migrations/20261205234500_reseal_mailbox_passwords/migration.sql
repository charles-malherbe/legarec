-- MAILBOX_SECRETS_KEY renewed from Secrets: the worker encrypts the passwords of the mailboxes again under the new key
-- (`reseal-mailbox-passwords`, then every night for what it would have left). The former keys stay: what they wrote opens.
GRANT UPDATE (password_cipher) ON mailboxes TO legarec_worker;
