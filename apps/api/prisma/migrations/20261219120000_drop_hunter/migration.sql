-- Hunter.io, which checked the e-mail addresses of the debtors since 13/12/2026, is removed (request of the user,
-- 19/12/2026: « Supprimer service du site Hunter.io »). Nothing asks it anything any more.
--
-- Erased here: its key in the vault, revoked or not (the journal keeps its lines, which name it as text); the three settings
-- of Paramètres techniques › Vérification des e-mails; the verifications still waiting in the queue `checks`, which goes on
-- for the BODACC. The settings go first: the worker of the release before, still running, then queues nothing more.
--
-- Kept: an address Hunter.io had set aside stays set aside (`case_contacts.email_check`), until a colleague uses it anyway.
-- The columns, `email_check_months` and the functions of 20261213100000_email_checks stay, read by nothing but the release
-- before: it can be put back without a migration. HUNTER_API_KEY stays in the type `secret_name`, as OVH_SMS_*, never again
-- in the vault: the API refuses it (`serviceSecret`).

ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
DELETE FROM settings WHERE key IN ('technical.verification.mode', 'technical.verification.monthly', 'technical.verification.new');
ALTER TABLE settings FORCE ROW LEVEL SECURITY;

ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE name::text = 'HUNTER_API_KEY';
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;

ALTER TABLE outbox NO FORCE ROW LEVEL SECURITY;
DELETE FROM outbox WHERE queue = 'checks' AND name IN ('verify-email', 'verify-emails') AND done_at IS NULL AND failed_at IS NULL;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;
