-- The columns of an imported file (DECISIONS.md, 06/12/2026): when they are not those of the model, the Director says which
-- column is which, helped by a proposal of the assistant. The lines of the file wait in the import, as its claims do, until
-- the columns are chosen; the proposal is asked from the names of the columns and the shape of their values, never a value.

ALTER TABLE claim_imports
  -- The names of the columns of the file, and its lines, kept only while a column of the model is missing.
  ADD COLUMN headers jsonb CHECK (headers IS NULL OR (jsonb_typeof(headers) = 'array' AND jsonb_array_length(headers) <= 60 AND octet_length(headers::text) <= 20000)),
  ADD COLUMN pending_rows jsonb CHECK (pending_rows IS NULL OR (jsonb_typeof(pending_rows) = 'array' AND octet_length(pending_rows::text) <= 4000000));
-- Read again with the columns chosen: still waiting for the confirmation.
CREATE POLICY staff_columns ON claim_imports FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'PENDING' AND expires_at > now())
  WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR' AND by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'PENDING');
GRANT SELECT (headers, pending_rows), INSERT (headers, pending_rows), UPDATE (lines, valid, total_cents, headers, pending_rows) ON claim_imports TO legarec_staff;

-- Each proposal of the columns, kept as the suggestions of a case are (docs/ia.md): what was sent in short, the model, the
-- version of the prompt, the cost and the decision. No case, so a table of its own; no link to the import, which goes after
-- 30 days, while the journal keeps a year.
CREATE TABLE ai_import_columns (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  import_id uuid NOT NULL,
  asked_by uuid NOT NULL REFERENCES users (id),
  outcome ai_outcome NOT NULL,
  input_summary text NOT NULL CHECK (length(input_summary) <= 300),
  output jsonb CHECK (output IS NULL OR octet_length(output::text) <= 20000),
  model text CHECK (length(model) <= 120),
  prompt_version text NOT NULL CHECK (prompt_version ~ '^[a-z0-9-]{1,40}$'),
  input_tokens integer NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
  output_tokens integer NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
  cost_micro bigint NOT NULL DEFAULT 0 CHECK (cost_micro >= 0),
  decision ai_decision NOT NULL DEFAULT 'PENDING',
  decided_by uuid REFERENCES users (id),
  decided_at timestamptz(3),
  decided_for uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX ai_import_columns_import ON ai_import_columns (import_id, created_at DESC);
CREATE INDEX ai_import_columns_month ON ai_import_columns (created_at);
CALL app.secure('ai_import_columns');
-- Read and decided by whoever asked; written by the worker alone.
CREATE POLICY staff_own ON ai_import_columns FOR SELECT TO legarec_staff USING (asked_by = (SELECT app.user_id()));
CREATE POLICY staff_decide ON ai_import_columns FOR UPDATE TO legarec_staff
  USING (asked_by = (SELECT app.user_id()) AND outcome = 'SUGGESTED') WITH CHECK (asked_by = (SELECT app.user_id()));
GRANT SELECT (id, import_id, asked_by, outcome, output, decision, created_at), UPDATE (decision) ON ai_import_columns TO legarec_staff;
CREATE TRIGGER note_ai_decision BEFORE UPDATE ON ai_import_columns FOR EACH ROW EXECUTE FUNCTION app.note_ai_decision();
CREATE POLICY worker_all ON ai_import_columns TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, import_id, outcome, decision, created_at),
  INSERT (import_id, asked_by, outcome, input_summary, output, model, prompt_version, input_tokens, output_tokens, cost_micro, decision)
  ON ai_import_columns TO legarec_worker;
CREATE POLICY retention_purge ON ai_import_columns FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 year');
CREATE POLICY retention_read ON ai_import_columns FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON ai_import_columns TO legarec_retention;
CREATE POLICY definer_read ON ai_import_columns FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (id, created_at, outcome, input_summary, model, prompt_version, input_tokens, output_tokens, cost_micro, decision, decided_by, asked_by)
  ON ai_import_columns TO legarec_definer;

-- The budget and the journal count both: the budget is the firm's, whatever the feature.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.ai_spent() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(sum(cost_micro), 0)::bigint FROM (
    SELECT s.cost_micro, s.created_at FROM public.ai_suggestions s
    UNION ALL SELECT i.cost_micro, i.created_at FROM public.ai_import_columns i
  ) spent
  WHERE app.actor_kind() = 'SYSTEM' AND created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris'
$$;
CREATE OR REPLACE FUNCTION app.ai_month_spent() RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() NOT IN ('DIRECTOR', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT coalesce(sum(cost_micro), 0)::bigint FROM (
      SELECT s.cost_micro, s.created_at FROM public.ai_suggestions s
      UNION ALL SELECT i.cost_micro, i.created_at FROM public.ai_import_columns i
    ) spent
    WHERE created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris');
END
$$;
CREATE OR REPLACE FUNCTION app.ai_journal(page_size integer, skip integer)
RETURNS TABLE (
  id uuid, created_at timestamptz, feature text, outcome text, decision text, model text, prompt_version text, input_summary text,
  input_tokens integer, output_tokens integer, cost_micro bigint, colleague text, case_reference text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() NOT IN ('DIRECTOR', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY
  SELECT j.* FROM (
    SELECT s.id, s.created_at::timestamptz, s.feature::text, s.outcome::text, s.decision::text, s.model, s.prompt_version, s.input_summary,
      s.input_tokens, s.output_tokens, s.cost_micro,
      (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = coalesce(s.decided_by, s.asked_by)),
      CASE WHEN app.can_read_case(c.officer_id) THEN c.reference END
    FROM public.ai_suggestions s JOIN public.cases c ON c.id = s.case_id
    UNION ALL
    SELECT i.id, i.created_at::timestamptz, 'IMPORT_COLUMNS', i.outcome::text, i.decision::text, i.model, i.prompt_version, i.input_summary,
      i.input_tokens, i.output_tokens, i.cost_micro,
      (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = coalesce(i.decided_by, i.asked_by)),
      NULL::text
    FROM public.ai_import_columns i
  ) j
  ORDER BY j.created_at DESC, j.id DESC
  LIMIT least(greatest(page_size, 1), 100) OFFSET greatest(skip, 0);
END
$$;
CREATE OR REPLACE FUNCTION app.ai_journal_totals(OUT total bigint, OUT suggested bigint, OUT accepted bigint, OUT modified bigint, OUT ignored bigint, OUT reported bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() NOT IN ('DIRECTOR', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT count(*),
    count(*) FILTER (WHERE s.created_at > now() - interval '30 days' AND s.outcome = 'SUGGESTED'),
    count(*) FILTER (WHERE s.created_at > now() - interval '30 days' AND s.decision = 'ACCEPTED'),
    count(*) FILTER (WHERE s.created_at > now() - interval '30 days' AND s.decision = 'MODIFIED'),
    count(*) FILTER (WHERE s.created_at > now() - interval '30 days' AND s.decision = 'IGNORED'),
    count(*) FILTER (WHERE s.created_at > now() - interval '30 days' AND s.decision = 'REPORTED')
  INTO total, suggested, accepted, modified, ignored, reported
  FROM (
    SELECT a.created_at, a.outcome, a.decision FROM public.ai_suggestions a
    UNION ALL SELECT i.created_at, i.outcome, i.decision FROM public.ai_import_columns i
  ) s;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
