-- RESEND_ACCOUNT_API_KEY is withdrawn from the names of the vault: the e-mails of the accounts leave with RESEND_API_KEY,
-- as the reminders (question 217, decisions of 27/11 and 28/11/2026). An enum value cannot be dropped, so the type is
-- rebuilt. A key stored under that name opened nothing since then: its row goes, revoked or not (the journal keeps its
-- lines, which name the key as text). What the type carries is rebuilt with it: the generated column `kind` (a column used
-- by a generated column keeps its type), its constraint and its column rights, and the three functions that take a name.

ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE name = 'RESEND_ACCOUNT_API_KEY';
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;

DROP FUNCTION app.save_secret(uuid, secret_name, bytea, secret_rotation);
DROP FUNCTION app.internal_key(secret_name);
DROP FUNCTION app.first_internal_key(uuid, secret_name, bytea);

ALTER TABLE vault_secrets DROP CONSTRAINT vault_secrets_internal;
ALTER TABLE vault_secrets DROP COLUMN kind;
ALTER TYPE secret_name RENAME TO secret_name_old;
CREATE TYPE secret_name AS ENUM (
  'RESEND_API_KEY', 'RESEND_WEBHOOK_SECRET', 'MYSENDINGBOX_API_KEY', 'MYSENDINGBOX_TEST_API_KEY', 'S3_ACCESS_KEY', 'S3_SECRET_KEY',
  'OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY', 'OVH_SMS_APP_KEY', 'OVH_SMS_APP_SECRET', 'OVH_SMS_CONSUMER_KEY', 'OVH_SMS_SERVICE_NAME',
  'COLLECTION_MAILBOX_PASSWORD', 'TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET', 'AI_API_KEY', 'MAILBOX_SECRETS_KEY', 'ACCESS_CODE_KEY', 'LOOKUP_KEY'
);
ALTER TABLE vault_secrets ALTER COLUMN name TYPE secret_name USING name::text::secret_name;
DROP TYPE secret_name_old;
ALTER TABLE vault_secrets ADD COLUMN kind secret_kind NOT NULL GENERATED ALWAYS AS (
  CASE WHEN name IN ('MAILBOX_SECRETS_KEY', 'ACCESS_CODE_KEY', 'LOOKUP_KEY') THEN 'INTERNAL'::secret_kind ELSE 'SERVICE'::secret_kind END) STORED;
ALTER TABLE vault_secrets ADD CONSTRAINT vault_secrets_internal CHECK (kind = 'SERVICE' OR status = 'VALID');
GRANT SELECT (kind) ON vault_secrets TO legarec_definer, legarec_staff;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261125210000_vault).
CREATE FUNCTION app.save_secret(wanted_id uuid, wanted secret_name, cipher bytea, every secret_rotation) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.vault_secrets (id, name, value_cipher, rotation) VALUES (wanted_id, wanted, cipher, every);
  -- Internal keys are drawn by the API, never typed.
  IF (SELECT kind FROM public.vault_secrets WHERE id = wanted_id) <> 'SERVICE' THEN
    PERFORM app.refuse('42501');
  END IF;
END
$$;

-- As before (migration 20261125234000_access_codes).
CREATE FUNCTION app.internal_key(wanted secret_name) RETURNS TABLE (id uuid, value_cipher bytea, rotated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.value_cipher, s.rotated_at FROM public.vault_secrets s WHERE s.name = wanted AND s.kind = 'INTERNAL' AND app.actor_kind() IN ('STAFF', 'SYSTEM')
$$;
CREATE FUNCTION app.first_internal_key(wanted_id uuid, wanted secret_name, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF wanted NOT IN ('MAILBOX_SECRETS_KEY', 'ACCESS_CODE_KEY', 'LOOKUP_KEY') OR app.actor_kind() NOT IN ('STAFF', 'SYSTEM') OR (wanted = 'MAILBOX_SECRETS_KEY' AND app.actor_kind() = 'STAFF' AND NOT app.acts_as_director('TECHNICAL')) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.vault_secrets (id, name, value_cipher, rotation) VALUES (wanted_id, wanted, cipher, 'MANUAL')
  ON CONFLICT (name) WHERE status <> 'REVOKED' DO NOTHING;
END
$$;

GRANT EXECUTE ON FUNCTION app.save_secret(uuid, secret_name, bytea, secret_rotation) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.internal_key(secret_name), app.first_internal_key(uuid, secret_name, bytea) TO legarec_staff, legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
