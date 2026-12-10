-- An e-mail reminder noted « non envoyée » because Resend itself said so (`PROVIDER_FAILED`, `PROVIDER_SUPPRESSED`), that Resend then shows to have
-- left after all, is noted « envoyée » again (question 223, answer of 07/12/2026): once, on the date Resend proved it,
-- with the message it names. Nothing else may come back: a line settled as sent never changes, and a failure that
-- Resend never spoke of (refused at the call, never taken) has no message there.

CREATE OR REPLACE FUNCTION app.keep_sending() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  -- A failure reported by the provider, of an e-mail, proved to have left: the one way back (question 223).
  proved boolean := TG_OP = 'UPDATE' AND OLD.status = 'FAILED' AND NEW.status = 'SENT' AND OLD.channel = 'EMAIL'
    AND OLD.failure IN ('PROVIDER_FAILED', 'PROVIDER_SUPPRESSED') AND NOT OLD.simulated AND NOT NEW.simulated
    AND NEW.failure IS NULL AND NEW.sent_at IS NOT NULL AND NEW.confirmed_at IS NOT NULL AND NEW.sent_at = NEW.confirmed_at
    AND NEW.document_id IS NOT DISTINCT FROM OLD.document_id;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'QUEUED' OR NEW.simulated OR NEW.sent_at IS NOT NULL OR NEW.provider_ref IS NOT NULL OR NEW.failure IS NOT NULL
      OR NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL
      OR NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL THEN
      RAISE EXCEPTION 'a sending starts queued' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.case_id, NEW.creditor_id, NEW.channel, NEW.template, NEW.level, NEW.contact_id, NEW.created_by, NEW.on_behalf_of_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.case_id, OLD.creditor_id, OLD.channel, OLD.template, OLD.level, OLD.contact_id, OLD.created_by, OLD.on_behalf_of_id, OLD.created_at)
    OR (NOT proved AND OLD.status IN ('SENT', 'FAILED') AND (NEW.status, NEW.simulated, NEW.provider_ref, NEW.failure, NEW.sent_at, NEW.document_id)
      IS DISTINCT FROM (OLD.status, OLD.simulated, OLD.provider_ref, OLD.failure, OLD.sent_at, OLD.document_id))
    OR NOT ((OLD.status = 'QUEUED' AND NEW.status IN ('QUEUED', 'UNCERTAIN', 'FAILED'))
      OR (OLD.status = 'UNCERTAIN' AND NEW.status IN ('UNCERTAIN', 'SENT', 'FAILED'))
      OR (OLD.status IN ('SENT', 'FAILED') AND NEW.status = OLD.status)
      OR proved)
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
    OR (OLD.acknowledgment_id IS NOT NULL AND NEW.acknowledgment_id IS DISTINCT FROM OLD.acknowledgment_id)
    OR ((NEW.status IN ('QUEUED', 'UNCERTAIN') OR NEW.simulated OR (NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)))
      AND (NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL))
    OR ((NEW.status <> 'SENT' OR NEW.simulated) AND (NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'what the provider said of a sending is written once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

-- The lines already proved to have left under the rule of before (still « non envoyée », with the date Resend proved it):
-- « envoyée » on that date, as the new rule writes them.
UPDATE sendings SET status = 'SENT', failure = NULL, sent_at = confirmed_at
WHERE status = 'FAILED' AND channel = 'EMAIL' AND NOT simulated AND confirmed_at IS NOT NULL AND failure IN ('PROVIDER_FAILED', 'PROVIDER_SUPPRESSED');
