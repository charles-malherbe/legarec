-- Undoes 20261218100000_bank_invoice_matching by hand, with the account that applies the migrations; never run by `migrate`
-- (it reads `migration.sql` alone). Afterwards, delete its line of `_migrations` and deploy the code of before.
-- The value BANK_FEED_FAILED of `notification_kind` stays (PostgreSQL never removes a value of an enum); its notifications go.
BEGIN;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The functions of 20261217170000_accounting and 20261209150000_director_alerts_by_email come back as they were: copy
-- their bodies from those two files (app.bank_match, app.bank_unmatch, app.bank_applied, app.bank_not_applied,
-- app.bank_auto_match, app.bank_apply_auto, app.service_settings, app.queue_director_alerts), then:
DROP FUNCTION app.bank_match_invoices(uuid, uuid, text, bigint, integer, uuid[], text);
DROP FUNCTION app.bank_reject(uuid, uuid, integer);
DROP FUNCTION app.bank_rule_inputs(uuid[]);
DROP FUNCTION app.bank_rules_to_try();
DROP FUNCTION app.bank_rule_match(uuid, uuid, uuid[], text);
DROP FUNCTION app.bank_list(text, date, date, integer);
DROP FUNCTION app.bank_unpaid_invoices(integer);
DROP FUNCTION app.bank_reconciliation(date, date);
DROP FUNCTION app.tell_bank_failure(uuid, text);
DROP POLICY definer_read_bank_failed ON notifications;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- app.purge_accounting_lines as in 20261217170000_accounting (copy its body), then:
-- app.tell_bank_consent is kept as redefined here: the version of 20261217170000_accounting wrote the connection in
-- notifications.target_id (a foreign key to users) and failed the reading of the account ten days before the consent ends.
DROP FUNCTION app.purge_bank_match_events();
DROP FUNCTION app.bank_event(uuid, text);
DROP FUNCTION app.invoice_left_before_transfers(uuid);
DROP FUNCTION app.norm_ref(text);

DELETE FROM notifications WHERE kind::text = 'BANK_FEED_FAILED';
DROP TABLE bank_payers;
DROP TABLE bank_match_events;
-- Only once no CSV import is left (otherwise keep the constraint as it is).
ALTER TABLE bank_imports DROP CONSTRAINT bank_imports_format_check;
ALTER TABLE bank_imports ADD CONSTRAINT bank_imports_format_check CHECK (format IN ('CAMT053', 'OFX'));
ALTER TABLE bank_transactions DROP COLUMN match_rule, DROP COLUMN invoice_ids, DROP COLUMN rules_tried_at;
DELETE FROM settings WHERE key IN ('technical.banque.pointage', 'technical.banque.ecart');

COMMIT;
