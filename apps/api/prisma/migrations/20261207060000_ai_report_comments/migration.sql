-- The comment of a report (DECISIONS.md, 06/12/2026): a few sentences on the figures of a period, proposed by the assistant
-- from aggregates only (amounts, counts, rates; never a name nor a contact detail), then applied or ignored by whoever asked.
-- Applied, it goes into their PDF of the same period; otherwise the PDF has none. Kept as the other suggestions are: what was
-- sent in short, the model, the version of the prompt, the cost and the decision. No case, so a table of its own.
CREATE TABLE ai_report_comments (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- Null: every creditor the colleague reads.
  creditor_id uuid,
  period text NOT NULL CHECK (period IN ('month', 'quarter', 'year')),
  asked_by uuid NOT NULL REFERENCES users (id),
  outcome ai_outcome NOT NULL,
  input_summary text NOT NULL CHECK (length(input_summary) <= 300),
  output jsonb CHECK (output IS NULL OR octet_length(output::text) <= 20000),
  model text CHECK (length(model) <= 120),
  prompt_version text NOT NULL CHECK (prompt_version ~ '^[a-z0-9-]{1,40}$'),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_micro bigint NOT NULL DEFAULT 0 CHECK (cost_micro >= 0),
  -- Applied, ignored, or back to pending when the colleague undoes it (« Annuler »).
  decision ai_decision NOT NULL DEFAULT 'PENDING' CHECK (decision IN ('PENDING', 'ACCEPTED', 'IGNORED')),
  decided_by uuid REFERENCES users (id),
  decided_at timestamptz(3),
  decided_for uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX ai_report_comments_asked ON ai_report_comments (asked_by, created_at DESC);
CREATE INDEX ai_report_comments_month ON ai_report_comments (created_at);
CALL app.secure('ai_report_comments');
-- Read and decided by whoever asked; written by the worker alone.
CREATE POLICY staff_own ON ai_report_comments FOR SELECT TO legarec_staff USING (asked_by = (SELECT app.user_id()));
CREATE POLICY staff_decide ON ai_report_comments FOR UPDATE TO legarec_staff
  USING (asked_by = (SELECT app.user_id()) AND outcome = 'SUGGESTED') WITH CHECK (asked_by = (SELECT app.user_id()));
GRANT SELECT (id, creditor_id, period, asked_by, outcome, output, decision, decided_by, decided_at, created_at), UPDATE (decision)
  ON ai_report_comments TO legarec_staff;
-- Who decided, when, and for whom: from the session, never from the request. Undone, nobody decided.
CREATE FUNCTION app.note_ai_report_decision() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.decision IS DISTINCT FROM OLD.decision THEN
    IF NEW.decision = 'PENDING' THEN
      NEW.decided_by := NULL;
      NEW.decided_at := NULL;
      NEW.decided_for := NULL;
    ELSE
      NEW.decided_by := app.user_id();
      NEW.decided_at := now();
      NEW.decided_for := app.on_behalf_of();
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER note_ai_report_decision BEFORE UPDATE ON ai_report_comments FOR EACH ROW EXECUTE FUNCTION app.note_ai_report_decision();
CREATE POLICY worker_all ON ai_report_comments TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, creditor_id, period, outcome, decision, created_at),
  INSERT (creditor_id, period, asked_by, outcome, input_summary, output, model, prompt_version, input_tokens, output_tokens, cost_micro, decision)
  ON ai_report_comments TO legarec_worker;
CREATE POLICY retention_purge ON ai_report_comments FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 year');
CREATE POLICY retention_read ON ai_report_comments FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON ai_report_comments TO legarec_retention;
CREATE POLICY definer_read ON ai_report_comments FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (id, created_at, outcome, input_summary, model, prompt_version, input_tokens, output_tokens, cost_micro, decision, decided_by, asked_by)
  ON ai_report_comments TO legarec_definer;

-- UNION-PLACEHOLDER
