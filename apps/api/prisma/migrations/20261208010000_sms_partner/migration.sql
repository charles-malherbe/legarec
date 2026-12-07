-- SMS Partner instead of the SMS account of OVHcloud (07/12/2026). One key of the firm, typed in Paramètres techniques ›
-- Secrets, sends; what is sent and its fate go through the API of SMS Partner (`api.smspartner.fr/v1`). The answers of the
-- debtors cannot be read there: SMS Partner posts each one to the address given with the sending
-- (`/hooks/smspartner/<token>`, the token derived from the key), and the route only writes it here; the worker files it in
-- its conversation, as it did with what it read at OVH.

-- ---------------------------------------------------------------- The key
-- A value of the type once this migration is over: below, only the text of its name is compared. The four names of OVH stay
-- in the type, unused: their rows go, revoked or not (the journal keeps its lines, which name the key as text).
ALTER TYPE secret_name ADD VALUE 'SMSPARTNER_API_KEY' AFTER 'OVH_API_CONSUMER_KEY';
ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE name::text IN ('OVH_SMS_APP_KEY', 'OVH_SMS_APP_SECRET', 'OVH_SMS_CONSUMER_KEY', 'OVH_SMS_SERVICE_NAME');
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- The answers received
-- Written by the route of SMS Partner, read then removed by the worker once filed (a minute at most). The digest of what
-- was posted makes the same answer posted twice one line.
CREATE TABLE sms_inbox (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  sender text NOT NULL CHECK (sender ~ '^\+?[0-9]{6,16}$'),
  body text NOT NULL CHECK (char_length(body) <= 1600),
  -- SMS Partner says it is a STOP.
  stop boolean NOT NULL,
  received_at timestamptz(3) NOT NULL DEFAULT now()
);
CALL app.secure('sms_inbox');
CREATE POLICY worker_all ON sms_inbox TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, sender, body, stop, received_at), DELETE ON sms_inbox TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT INSERT (digest, sender, body, stop) ON sms_inbox TO legarec_definer;
CREATE POLICY definer_add ON sms_inbox FOR INSERT TO legarec_definer WITH CHECK (true);
CREATE POLICY definer_read ON sms_inbox FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (digest) ON sms_inbox TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The key of SMS Partner, for the worker that sends.
CREATE FUNCTION app.sms_partner_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'SMSPARTNER_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;

-- As before (migration 20261127230000_resend_webhooks), and the key of SMS Partner, whose token is checked by its route.
CREATE OR REPLACE FUNCTION app.hook_secret(wanted text, OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'HOOK' OR wanted IS NULL OR wanted NOT IN ('RESEND_WEBHOOK_SECRET', 'SMSPARTNER_API_KEY') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = wanted AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;

-- An answer posted by SMS Partner, once its token checked: written once, nothing else.
CREATE FUNCTION app.receive_sms(posted text, phone text, said text, stopped boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'HOOK' THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.sms_inbox (digest, sender, body, stop) VALUES (posted, phone, said, stopped) ON CONFLICT (digest) DO NOTHING;
END
$$;

REVOKE EXECUTE ON FUNCTION app.sms_partner_key(), app.receive_sms(text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.sms_partner_key() TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.receive_sms(text, text, text, boolean) TO legarec_hook;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

DROP FUNCTION app.ovh_sms_keys();
