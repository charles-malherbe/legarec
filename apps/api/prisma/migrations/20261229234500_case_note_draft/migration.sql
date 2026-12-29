-- « Résumer la conversation avec l'IA » in « Ajouter une note » (29/12/2026, docs/ia.md): a note proposed from the last
-- messages and calls of a case.
ALTER TYPE ai_feature ADD VALUE 'CASE_NOTE_DRAFT';

-- Who asked, for which case: nothing typed and nothing of the conversation, which the worker reads with the rights of its
-- author. Removed once answered; a day at most otherwise. As `email_subject_asks`.
CREATE TABLE case_note_asks (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX case_note_asks_case ON case_note_asks (case_id);
CREATE INDEX case_note_asks_asked_by ON case_note_asks (asked_by);
CALL app.secure('case_note_asks');
-- One's own only, on a case one acts on.
CREATE POLICY staff_own ON case_note_asks TO legarec_staff
  USING (asked_by = (SELECT app.user_id()))
  WITH CHECK (asked_by = (SELECT app.user_id()) AND case_id IN (SELECT c.id FROM cases c WHERE app.can_act_on_case(c.officer_id)));
GRANT SELECT (id, case_id, asked_by, created_at), INSERT (case_id, creditor_id), DELETE ON case_note_asks TO legarec_staff;
CREATE POLICY case_not_forgotten_add ON case_note_asks AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON case_note_asks AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY worker_all ON case_note_asks TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, case_id, asked_by, created_at), DELETE ON case_note_asks TO legarec_worker;
CREATE POLICY retention_purge ON case_note_asks FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 day');
CREATE POLICY retention_read ON case_note_asks FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON case_note_asks TO legarec_retention;

ALTER TABLE ai_suggestions DROP CONSTRAINT ai_suggestions_ask;
ALTER TABLE ai_suggestions ADD CONSTRAINT ai_suggestions_ask
  CHECK ((ask_id IS NOT NULL) = (feature::text IN ('CREDITOR_REQUEST_DRAFT', 'EMAIL_SUBJECT', 'CASE_NOTE_DRAFT')));
