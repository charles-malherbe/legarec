-- The tracking of registered letters by La Poste (API Suivi v2, 06/12/2026). MySendingBox gives the number La Poste tracks
-- a registered letter by; the worker asks La Poste with the key of the firm, typed in Paramètres techniques › Secrets.
-- What La Poste says is added beside what MySendingBox says, once each: the number of the letter, and the day the postman
-- left a notice because nobody signed for it (the letter then waits at the post office).

-- ---------------------------------------------------------------- The key of La Poste
-- A value of the type once this migration is over: below, only the text of its name is compared.
ALTER TYPE secret_name ADD VALUE 'LAPOSTE_API_KEY' AFTER 'MYSENDINGBOX_TEST_API_KEY';

-- ---------------------------------------------------------------- What La Poste says of a registered letter
ALTER TABLE sendings
  -- The number La Poste tracks the letter by, as MySendingBox gives it: a registered letter only.
  ADD COLUMN tracking_number text CHECK (tracking_number ~ '^[0-9A-Z]{11,15}$'),
  -- Nobody signed for it: the postman left a notice, and the letter waits at the post office.
  ADD COLUMN presented_at timestamptz(3),
  ADD CONSTRAINT sendings_tracking_number CHECK (tracking_number IS NULL OR channel = 'REGISTERED_LETTER'),
  -- A letter presented had been posted.
  ADD CONSTRAINT sendings_presented CHECK (presented_at IS NULL OR (channel = 'REGISTERED_LETTER' AND confirmed_at IS NOT NULL));

-- As before (migration 20261127230000_resend_webhooks), and the number and the notice of La Poste beside what the provider
-- said: written once each, on a line that left for real (sent, not simulated), never changed afterwards.
CREATE OR REPLACE FUNCTION app.keep_sending() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'QUEUED' OR NEW.simulated OR NEW.sent_at IS NOT NULL OR NEW.provider_ref IS NOT NULL OR NEW.failure IS NOT NULL
      OR NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL
      OR NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL THEN
      RAISE EXCEPTION 'a sending starts queued' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.case_id, NEW.creditor_id, NEW.channel, NEW.template, NEW.level, NEW.contact_id, NEW.created_by, NEW.on_behalf_of_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.case_id, OLD.creditor_id, OLD.channel, OLD.template, OLD.level, OLD.contact_id, OLD.created_by, OLD.on_behalf_of_id, OLD.created_at)
    OR (OLD.status IN ('SENT', 'FAILED') AND (NEW.status, NEW.simulated, NEW.provider_ref, NEW.failure, NEW.sent_at, NEW.document_id)
      IS DISTINCT FROM (OLD.status, OLD.simulated, OLD.provider_ref, OLD.failure, OLD.sent_at, OLD.document_id))
    OR NOT ((OLD.status = 'QUEUED' AND NEW.status IN ('QUEUED', 'UNCERTAIN', 'FAILED'))
      OR (OLD.status = 'UNCERTAIN' AND NEW.status IN ('UNCERTAIN', 'SENT', 'FAILED'))
      OR (OLD.status IN ('SENT', 'FAILED') AND NEW.status = OLD.status))
    OR (NEW.status <> 'SENT' AND (NEW.simulated OR NEW.sent_at IS NOT NULL OR NEW.provider_ref IS NOT NULL))
    OR (NEW.status <> 'FAILED' AND NEW.failure IS NOT NULL)
    OR (OLD.status = 'QUEUED' AND NEW.status = 'FAILED' AND coalesce(starts_with(NEW.failure, 'PROVIDER_'), false))
    OR (OLD.status = 'UNCERTAIN' AND NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)) THEN
    RAISE EXCEPTION 'a sending never goes back' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at)
    OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
    OR (OLD.undelivered_at IS NOT NULL AND (NEW.undelivered_at, NEW.undelivered_reason) IS DISTINCT FROM (OLD.undelivered_at, OLD.undelivered_reason)
      -- One change only: a reason that left the address alone becomes one that condemns it, on the date already written.
      AND NOT coalesce(NEW.undelivered_at = OLD.undelivered_at AND OLD.undelivered_reason IN ('BOUNCE', 'PROVIDER_FAILED')
        AND NEW.undelivered_reason IN ('HARD_BOUNCE', 'SUPPRESSED'), false))
    OR (OLD.complained_at IS NOT NULL AND NEW.complained_at IS DISTINCT FROM OLD.complained_at)
    OR (OLD.tracking_number IS NOT NULL AND NEW.tracking_number IS DISTINCT FROM OLD.tracking_number)
    OR (OLD.presented_at IS NOT NULL AND NEW.presented_at IS DISTINCT FROM OLD.presented_at)
    OR ((NEW.status IN ('QUEUED', 'UNCERTAIN') OR NEW.simulated OR (NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)))
      AND (NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL))
    OR ((NEW.status <> 'SENT' OR NEW.simulated) AND (NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'what the provider said of a sending is written once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

-- Read by whoever reads the case; written by the worker alone.
GRANT SELECT (tracking_number, presented_at) ON sendings TO legarec_staff;
GRANT SELECT (tracking_number, presented_at), UPDATE (tracking_number, presented_at) ON sendings TO legarec_worker;

-- ---------------------------------------------------------------- The key, for the worker alone
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261127100000_sendings), and the key of La Poste: read by the worker, never by the team.
CREATE OR REPLACE FUNCTION app.service_key(wanted text, OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted NOT IN ('RESEND_API_KEY', 'MYSENDINGBOX_API_KEY', 'MYSENDINGBOX_TEST_API_KEY', 'LAPOSTE_API_KEY') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = wanted AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
