-- The proof that La Poste took a registered letter (11/12/2026): MySendingBox gives it some time after the letter is posted
-- (`filing_proof`). The worker files it as it files the signed acknowledgment (migration 20261207220000_acknowledgment):
-- in the documents of the case, read by ClamAV; the line of the letter then names it, once.

ALTER TABLE sendings
  -- The document of the case that holds it.
  ADD COLUMN filing_proof_id uuid,
  ADD CONSTRAINT sendings_filing_proof FOREIGN KEY (filing_proof_id, case_id) REFERENCES documents (id, case_id),
  ADD CONSTRAINT sendings_filing_proved CHECK (filing_proof_id IS NULL OR (channel = 'REGISTERED_LETTER' AND status = 'SENT' AND NOT simulated));
-- One letter for each proof.
CREATE UNIQUE INDEX sendings_filing_proof ON sendings (filing_proof_id) WHERE filing_proof_id IS NOT NULL;

-- Written once, never with the request (beside app.keep_sending).
CREATE FUNCTION app.keep_filing_proof() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND NEW.filing_proof_id IS NOT NULL)
    OR (TG_OP = 'UPDATE' AND OLD.filing_proof_id IS NOT NULL AND NEW.filing_proof_id IS DISTINCT FROM OLD.filing_proof_id) THEN
    RAISE EXCEPTION 'the proof of a sending is written once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER keep_filing_proof BEFORE INSERT OR UPDATE ON sendings FOR EACH ROW EXECUTE FUNCTION app.keep_filing_proof();

-- Read by whoever reads the case (never by the creditor); written by the worker alone.
GRANT SELECT (filing_proof_id) ON sendings TO legarec_staff;
GRANT SELECT (filing_proof_id), UPDATE (filing_proof_id) ON sendings TO legarec_worker;
