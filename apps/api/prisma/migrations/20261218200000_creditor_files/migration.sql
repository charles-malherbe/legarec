-- « Dossier remis au créancier » (question 485, 18/12/2026): the PDF of a case prepared for its creditor, asked by whoever
-- acts on the case, written by the worker and filed among the documents of the case, unshared. The internal comments stay
-- out unless each was chosen: their identifiers are kept here with a digest of what was chosen, never their text.

CREATE TABLE creditor_files (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  -- Read in the session, never given: the columns are not granted for INSERT.
  requested_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  on_behalf_of_id uuid DEFAULT app.on_behalf_of() REFERENCES users (id),
  -- The comments chosen one by one; none by default.
  comment_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(comment_ids) <= 100 AND array_position(comment_ids, NULL) IS NULL),
  -- What they said when they were chosen: the worker writes nothing once one has changed.
  comments_digest text NOT NULL CHECK (comments_digest ~ '^[0-9a-f]{64}$'),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'FAILED')),
  failure text CHECK (failure IN ('FIRM_INCOMPLETE', 'CHANGED')),
  document_id uuid UNIQUE,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (document_id, case_id) REFERENCES documents (id, case_id),
  CONSTRAINT creditor_files_state CHECK (
    CASE status
      WHEN 'PENDING' THEN document_id IS NULL AND failure IS NULL
      WHEN 'READY' THEN document_id IS NOT NULL AND failure IS NULL
      ELSE document_id IS NULL AND failure IS NOT NULL
    END)
);
CREATE INDEX creditor_files_case ON creditor_files (case_id);

-- The team reads those of the cases it reads, and asks for one on those it acts on; nobody changes one but the worker.
CALL app.secure_case_table('creditor_files');
GRANT SELECT (id, case_id, creditor_id, requested_by, on_behalf_of_id, comment_ids, comments_digest, status, failure, document_id, created_at),
  INSERT (case_id, creditor_id, comment_ids, comments_digest) ON creditor_files TO legarec_staff;
GRANT SELECT (id, case_id, status), UPDATE (status, failure, document_id) ON creditor_files TO legarec_worker;
CREATE POLICY case_not_forgotten_add ON creditor_files AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON creditor_files AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));

-- Gone with the case once it is forgotten, as the comments; the PDF itself goes with the documents of the case.
CREATE FUNCTION app.forget_creditor_files() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.creditor_files WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_creditor_files AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_creditor_files();
CREATE POLICY forgetter_all ON creditor_files TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON creditor_files TO legarec_forgetter;
