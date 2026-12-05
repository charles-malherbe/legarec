-- Signed mandate agreement (question 198): the PDF the creditor signed, put on its page by the Director or the manager,
-- then shown in its portal. One row per file put: a replacement adds a row and keeps the former one (what was signed
-- stays provable); the creditor reads the most recent file that ClamAV found clean, and never its key.

CREATE TABLE creditor_agreements (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  creditor_id uuid NOT NULL REFERENCES creditors (id),
  -- Always a PDF: its real type is checked by the API, and the file has no name of its own.
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 15728640),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  scan_status scan_status NOT NULL DEFAULT 'PENDING',
  scanned_at timestamptz(3),
  uploaded_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT creditor_agreements_scanned CHECK ((scan_status = 'PENDING') = (scanned_at IS NULL))
);
CREATE INDEX creditor_agreements_creditor ON creditor_agreements (creditor_id, created_at DESC);

CALL app.secure('creditor_agreements');

-- Read by whoever reads the creditor (the policy of `creditors` decides); put by the Director and the manager, in their
-- own name, unscanned.
CREATE POLICY staff_read ON creditor_agreements FOR SELECT TO legarec_staff USING (creditor_id IN (SELECT c.id FROM creditors c));
CREATE POLICY staff_add ON creditor_agreements FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') AND uploaded_by = (SELECT app.user_id())
    AND scan_status = 'PENDING' AND scanned_at IS NULL AND creditor_id IN (SELECT c.id FROM creditors c));
GRANT SELECT (id, creditor_id, storage_key, size_bytes, sha256, scan_status, scanned_at, uploaded_by, created_at),
  INSERT (creditor_id, storage_key, size_bytes, sha256, scan_status, uploaded_by) ON creditor_agreements TO legarec_staff;
-- The analysis by ClamAV, as for the documents (task `scan-agreement`).
CREATE POLICY worker_read ON creditor_agreements FOR SELECT TO legarec_worker USING (true);
CREATE POLICY worker_scan ON creditor_agreements FOR UPDATE TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, creditor_id, storage_key, scan_status, scanned_at), UPDATE (scan_status, scanned_at) ON creditor_agreements TO legarec_worker;
-- The sweep of the files without a row: this column holds keys too.
CREATE POLICY definer_read ON creditor_agreements FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (id, creditor_id, storage_key, size_bytes, scan_status, created_at) ON creditor_agreements TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.referenced_files(keys text[]) RETURNS SETOF text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- The purge alone; and never a question larger than a batch of the sweep.
  IF current_setting('role') <> 'legarec_retention' OR keys IS NULL OR cardinality(keys) > 1000 THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT d.storage_key FROM public.documents d WHERE d.storage_key = ANY (keys);
  RETURN QUERY SELECT a.storage_key FROM public.creditor_agreements a WHERE a.storage_key = ANY (keys);
END
$$;

-- The agreement a creditor reads: its own, the most recent one found clean. No row when there is none yet.
CREATE FUNCTION app.partner_agreement(OUT id uuid, OUT storage_key text, OUT size_bytes integer, OUT created_at timestamptz)
RETURNS SETOF record
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  own uuid := app.partner_creditor();
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'CREDITOR' OR own IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT a.id, a.storage_key, a.size_bytes, a.created_at FROM public.creditor_agreements a
    WHERE a.creditor_id = own AND a.scan_status = 'CLEAN' ORDER BY a.created_at DESC, a.id DESC LIMIT 1;
END
$$;
REVOKE ALL ON FUNCTION app.partner_agreement() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.partner_agreement() TO legarec_partner;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
