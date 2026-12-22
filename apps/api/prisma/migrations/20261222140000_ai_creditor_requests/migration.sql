-- « Rédiger avec l'IA » in « Demander au créancier » (22/12/2026, docs/ia.md): the draft of a request to the creditor, asked
-- by a colleague who acts on the case, from what they noted and what the case says of the debt.

ALTER TYPE ai_feature ADD VALUE 'CREDITOR_REQUEST_DRAFT';

-- What was noted for the assistant: kept until the worker read it (a task carries identifiers only), then removed by it; a
-- day at most otherwise. Never in the journal.
CREATE TABLE creditor_request_asks (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  topic creditor_request_topic NOT NULL,
  note text NOT NULL CHECK (length(note) <= 2000),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX creditor_request_asks_case ON creditor_request_asks (case_id);
CREATE INDEX creditor_request_asks_asked_by ON creditor_request_asks (asked_by);
CALL app.secure('creditor_request_asks');
-- One's own only, on a case one acts on.
CREATE POLICY staff_own ON creditor_request_asks TO legarec_staff
  USING (asked_by = (SELECT app.user_id()))
  WITH CHECK (asked_by = (SELECT app.user_id()) AND case_id IN (SELECT c.id FROM cases c WHERE app.can_act_on_case(c.officer_id)));
GRANT SELECT (id, case_id, asked_by, created_at), INSERT (case_id, creditor_id, topic, note), DELETE ON creditor_request_asks TO legarec_staff;
-- Nothing added to an anonymized case nor changed in it, whatever the role.
CREATE POLICY case_not_forgotten_add ON creditor_request_asks AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON creditor_request_asks AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY worker_all ON creditor_request_asks TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, case_id, asked_by, topic, note, created_at), DELETE ON creditor_request_asks TO legarec_worker;
CREATE POLICY retention_purge ON creditor_request_asks FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 day');
CREATE POLICY retention_read ON creditor_request_asks FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON creditor_request_asks TO legarec_retention;

-- The draft in the journal, tied to what was asked by its identifier (the note itself is gone). The feature is compared as
-- text: the new value cannot be used before commit.
ALTER TABLE ai_suggestions ADD COLUMN ask_id uuid;
ALTER TABLE ai_suggestions ADD CONSTRAINT ai_suggestions_ask CHECK ((ask_id IS NOT NULL) = (feature::text = 'CREDITOR_REQUEST_DRAFT'));
CREATE UNIQUE INDEX ai_suggestions_ask ON ai_suggestions (ask_id) WHERE ask_id IS NOT NULL;
GRANT SELECT (ask_id) ON ai_suggestions TO legarec_staff;
GRANT SELECT (ask_id), INSERT (ask_id) ON ai_suggestions TO legarec_worker;
