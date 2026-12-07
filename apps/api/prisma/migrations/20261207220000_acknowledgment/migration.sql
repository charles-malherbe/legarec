-- The signed acknowledgment of receipt of a registered letter (question 316, 07/12/2026). Some days after La Poste delivered
-- a registered letter posted for real, MySendingBox gives its proof of delivery (`delivery_proof`); the worker downloads it,
-- outside any transaction, checks what the file really is, and files it in the documents of the case (« AR signé »), read
-- by ClamAV like every file received. The line of the letter then names it, once.

-- ---------------------------------------------------------------- A file received from a provider
-- A value of the type once this migration is over: nothing below uses it.
ALTER TYPE document_source ADD VALUE 'PROVIDER';

-- ---------------------------------------------------------------- The acknowledgment of a registered letter
ALTER TABLE sendings
  -- The document of the case that holds it.
  ADD COLUMN acknowledgment_id uuid,
  ADD CONSTRAINT sendings_acknowledgment FOREIGN KEY (acknowledgment_id, case_id) REFERENCES documents (id, case_id),
  -- A registered letter that was delivered.
  ADD CONSTRAINT sendings_acknowledged CHECK (acknowledgment_id IS NULL OR (channel = 'REGISTERED_LETTER' AND delivered_at IS NOT NULL));
-- One letter for each acknowledgment.
CREATE UNIQUE INDEX sendings_acknowledgment ON sendings (acknowledgment_id) WHERE acknowledgment_id IS NOT NULL;

-- As before (migration 20261207110000_postal_tracking), and the acknowledgment beside what the provider said: written once,
-- on a line that left for real (sent, not simulated), never changed afterwards.
CREATE OR REPLACE FUNCTION app.keep_sending() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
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
    OR (OLD.acknowledgment_id IS NOT NULL AND NEW.acknowledgment_id IS DISTINCT FROM OLD.acknowledgment_id)
    OR ((NEW.status IN ('QUEUED', 'UNCERTAIN') OR NEW.simulated OR (NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)))
      AND (NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL))
    OR ((NEW.status <> 'SENT' OR NEW.simulated) AND (NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'what the provider said of a sending is written once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

-- Read by whoever reads the case (never by the creditor); written by the worker alone.
GRANT SELECT (acknowledgment_id) ON sendings TO legarec_staff;
GRANT SELECT (acknowledgment_id), UPDATE (acknowledgment_id) ON sendings TO legarec_worker;
