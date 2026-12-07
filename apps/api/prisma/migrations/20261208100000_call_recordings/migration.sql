-- The recordings of the calls (question 245; decisions of 25/11/2026, questions 104 and 117, and of 26/11/2026): once the
-- sheet of a call says the recording was announced, the worker reads it at 3CX, encrypts it with a key of the vault bound
-- to its row, and puts it in the storage of the files (`Storage`: the disk of the server, or the bucket once configured).
-- One row per call, never changed; 6 months after the copy, the purge of the night erases the file and the row (step
-- `call-recordings`). Read by whoever reads the case; listened to by the Director and the manager only (the API decides,
-- each listening goes in the audit).

CREATE TABLE call_recordings (
  -- Drawn by the worker before the file is encrypted: the cipher is bound to this row, copied to another it no longer opens.
  id uuid PRIMARY KEY,
  -- Emptied when the case is forgotten (app.forget_case), the call going with it; the file goes with the next purge.
  call_id uuid UNIQUE REFERENCES calls (id),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  storage_key text NOT NULL UNIQUE CHECK (storage_key ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  -- The encrypted file: at most the 25 MB read at 3CX, and the header of the cipher.
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 26215424),
  seconds integer NOT NULL CHECK (seconds BETWEEN 1 AND 86400),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  -- Written here, never passed: 6 months (decision of 24/11/2026).
  expires_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Europe/Paris')::date + interval '6 months')::date,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX call_recordings_case ON call_recordings (case_id, created_at);
CREATE INDEX call_recordings_expires ON call_recordings (expires_on);

-- Read by whoever reads the case; nobody of the team writes, changes nor removes one.
CALL app.secure_case_table('call_recordings');
DROP POLICY staff_insert ON call_recordings;
DROP POLICY staff_update ON call_recordings;
DROP POLICY staff_delete ON call_recordings;
CREATE POLICY case_not_forgotten_add ON call_recordings AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON call_recordings AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (id, call_id, case_id, creditor_id, storage_key, size_bytes, seconds, created_at, expires_on) ON call_recordings TO legarec_staff;
-- The worker copies it, once per call; the total size kept bounds what goes on the disk.
GRANT SELECT (id, call_id, size_bytes), INSERT (id, call_id, case_id, creditor_id, storage_key, size_bytes, seconds) ON call_recordings TO legarec_worker;
-- The purge of the night: the file, then the row, once its day has come.
CREATE POLICY retention_read ON call_recordings FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON call_recordings FOR DELETE TO legarec_retention
  USING (expires_on <= (now() AT TIME ZONE 'Europe/Paris')::date);
GRANT SELECT (id, storage_key, expires_on), DELETE ON call_recordings TO legarec_retention;
-- The sweep of the files without a row: this column holds keys too.
CREATE POLICY definer_read ON call_recordings FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (storage_key) ON call_recordings TO legarec_definer;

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
  RETURN QUERY SELECT r.storage_key FROM public.call_recordings r WHERE r.storage_key = ANY (keys);
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Retention: a case forgotten (5 years after its close, or an erasure asked) loses its calls; their recordings are due at
-- once. A new version of app.forget_case() (migration 20261207210000_insolvency_watch), still owned by legarec_forgetter.
CREATE POLICY forgetter_all ON call_recordings TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id, expires_on), UPDATE (call_id, expires_on) ON call_recordings TO legarec_forgetter;
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_case(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  debtor_name text;
  given_name text;
  contact text;
BEGIN
  DELETE FROM public.case_contact_events WHERE case_id = target;
  -- The history stays without names (question 169): what was typed goes, a title that names the debtor or the person to
  -- reach is replaced, who of the team acted stays (question 132).
  SELECT nullif(btrim(d.name), ''), nullif(btrim(c.deposited_name), ''), nullif(btrim(c.contact_name), '') INTO debtor_name, given_name, contact
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id WHERE c.id = target;
  -- Names compared without accents, signs nor legal forms (« SARL Dupont » finds « Dupont »).
  UPDATE public.case_events e SET detail = NULL,
    title = CASE WHEN EXISTS (SELECT 1 FROM unnest(ARRAY[debtor_name, given_name, contact]) AS n(value)
        WHERE length(app.plain_name(n.value)) >= 3 AND strpos(app.plain_name(e.title), app.plain_name(n.value)) > 0) THEN 'Événement du dossier' ELSE e.title END
  WHERE e.case_id = target;
  -- The original of a letter that carried the code (question 118), before the copy it belongs to.
  DELETE FROM public.sealed_letters WHERE case_id = target;
  -- What left for the debtor (lot Q), before the coordinates it points at: whom it reached goes.
  DELETE FROM public.sendings WHERE case_id = target;
  -- The recordings of its calls (question 245): no longer tied to a call, and due at once; their files go with the next
  -- purge (step `call-recordings`).
  UPDATE public.call_recordings SET call_id = NULL, expires_on = least(expires_on, (now() AT TIME ZONE 'Europe/Paris')::date)
  WHERE case_id = target;
  -- The calls (lot T): who answered, what was said and promised go with the case.
  DELETE FROM public.calls WHERE case_id = target;
  -- The collective procedures of the debtor seen by the case, and why a suspension was lifted (watch of the BODACC).
  DELETE FROM public.case_insolvencies WHERE case_id = target;
  DELETE FROM public.case_contacts WHERE case_id = target;
  DELETE FROM public.portal_message_attachments WHERE case_id = target;
  DELETE FROM public.portal_messages WHERE case_id = target;
  DELETE FROM public.planned_reminders WHERE case_id = target;
  DELETE FROM public.debtor_links WHERE case_id = target;
  DELETE FROM public.ai_suggestions WHERE case_id = target;
  DELETE FROM public.litigation_files WHERE case_id = target;
  -- The plans and the payments stay; who accepted from where, why the firm decided, why a cheque bounced, go.
  UPDATE public.payment_plans SET accepted_ip = NULL WHERE case_id = target AND accepted_ip IS NOT NULL;
  UPDATE public.plan_approvals SET reason = NULL WHERE case_id = target AND reason IS NOT NULL;
  UPDATE public.payments SET bounce_reason = NULL WHERE case_id = target AND bounce_reason IS NOT NULL;
  -- The attachments, but the pieces of accounting (receipts, signed plans): their files go with the next purge.
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now(), visible_to_debtor = false,
    shared_with_creditor_at = NULL, shared_by = NULL
  WHERE d.case_id = target AND d.purged_at IS NULL AND d.retention_class = 'CASE'
    AND NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.document_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_plans p WHERE p.document_id = d.id);
  UPDATE public.cases c SET debtor_siret = NULL, debtor_address = NULL, debtor_postal_code = NULL, debtor_city = NULL, contact_name = NULL,
    contact_title = NULL, external_reference = NULL, deposited_name = NULL, anonymized_at = now()
  WHERE c.id = target;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
