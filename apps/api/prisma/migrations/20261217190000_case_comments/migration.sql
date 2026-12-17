-- « Commentaires » of a case (demande de l'utilisateur du 17/12/2026): internal comments of the team on the debtor in
-- general, or on one invoice of the case. Read by whoever reads the case, written by whoever acts on it; each author edits
-- or deletes their own only, a deletion being undone by the « Annuler » of its toast. Never read by the creditor nor the
-- debtor: no right is given to their roles, and nothing here reaches a PDF, an e-mail, an export or the AI.
-- Unlike the « Note » of the history (case_events, added only), a comment changes: it has its own table.

CREATE TABLE case_comments (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  -- Null: about the debtor in general.
  invoice_id uuid,
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 2000),
  -- Read in the session, never given: the columns are not granted for INSERT.
  author_id uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  on_behalf_of_id uuid DEFAULT app.on_behalf_of() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  edited_at timestamptz(3),
  deleted_at timestamptz(3),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  -- An invoice of the same case.
  FOREIGN KEY (invoice_id, case_id) REFERENCES case_invoices (id, case_id)
);
CREATE INDEX case_comments_case ON case_comments (case_id, created_at DESC);

-- The team reads the comments of the cases it reads, and writes on those it acts on (app.secure_case_table); nobody else.
CALL app.secure_case_table('case_comments');
GRANT SELECT (id, case_id, creditor_id, invoice_id, text, author_id, on_behalf_of_id, created_at, edited_at, deleted_at) ON case_comments TO legarec_staff;
GRANT INSERT (case_id, creditor_id, invoice_id, text) ON case_comments TO legarec_staff;
-- No DELETE: a comment deleted is marked, so that « Annuler » brings it back; the case forgotten takes it away.
GRANT UPDATE (text, edited_at, deleted_at) ON case_comments TO legarec_staff;
-- In one's own name, and for whom one acts; changed by its author alone, whatever the role (the Director included).
CREATE POLICY staff_own_add ON case_comments AS RESTRICTIVE FOR INSERT TO legarec_staff
  WITH CHECK (author_id = app.user_id() AND on_behalf_of_id IS NOT DISTINCT FROM app.on_behalf_of());
CREATE POLICY staff_own_change ON case_comments AS RESTRICTIVE FOR UPDATE TO legarec_staff
  USING (author_id = app.user_id()) WITH CHECK (author_id = app.user_id());

-- Nothing added to an anonymized case nor changed in it, whatever the role.
CREATE POLICY case_not_forgotten_add ON case_comments AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON case_comments AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));

-- Retention: kept as long as the case and its history (5 years after its close), then gone with what it holds of the
-- debtor, or at once with an erasure asked. A trigger, as for the requests to the creditor and the imported letters.
CREATE FUNCTION app.forget_case_comments() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.case_comments WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_case_comments AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_case_comments();
CREATE POLICY forgetter_all ON case_comments TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON case_comments TO legarec_forgetter;
