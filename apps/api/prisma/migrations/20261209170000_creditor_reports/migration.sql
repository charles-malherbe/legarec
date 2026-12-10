-- The written report to a creditor (question 313, answer of 07/12/2026): « Synthèse », « Actions menées », « Points
-- d’attention » and « Recommandations et prochaines étapes » of one month, pre-written by the assistant on request, read,
-- changed and sent by the Director (the cautious option, question 431). Sent, it goes into the monthly report of that
-- month in the creditor's space, beside the figures of its cases, payments and remittances; it never changes afterwards.
-- No case of its own: a table of the creditor, read by the Director, and by the worker once sent (to write the PDF).
CREATE TABLE creditor_reports (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  creditor_id uuid NOT NULL REFERENCES creditors (id),
  -- The first day of the month reported.
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  synthesis text NOT NULL DEFAULT '' CHECK (length(synthesis) <= 2000),
  actions text NOT NULL DEFAULT '' CHECK (length(actions) <= 2000),
  attention text NOT NULL DEFAULT '' CHECK (length(attention) <= 2000),
  recommendations text NOT NULL DEFAULT '' CHECK (length(recommendations) <= 2000),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'SENT')),
  -- Raised by each change of the text: the sending carries the one confirmed (409 if it changed since).
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_by uuid REFERENCES users (id),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  sent_by uuid REFERENCES users (id),
  sent_for uuid REFERENCES users (id),
  sent_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  UNIQUE (creditor_id, month),
  CHECK ((status = 'SENT') = (sent_at IS NOT NULL))
);

-- Who wrote and who sent, when, and for whom: from the session, never from the request. Sent, nothing changes any more.
CREATE FUNCTION app.note_creditor_report() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF OLD.status = 'SENT' THEN
      RAISE EXCEPTION 'sent report' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF (NEW.synthesis, NEW.actions, NEW.attention, NEW.recommendations) IS DISTINCT FROM (OLD.synthesis, OLD.actions, OLD.attention, OLD.recommendations) THEN
      NEW.version := OLD.version + 1;
    ELSE
      NEW.version := OLD.version;
    END IF;
    NEW.created_at := OLD.created_at;
  ELSE
    NEW.status := 'DRAFT';
    NEW.version := 1;
    NEW.created_at := now();
  END IF;
  NEW.updated_by := app.user_id();
  NEW.updated_at := now();
  IF NEW.status = 'SENT' THEN
    NEW.sent_by := app.user_id();
    NEW.sent_at := now();
    NEW.sent_for := app.on_behalf_of();
  ELSE
    NEW.sent_by := NULL;
    NEW.sent_at := NULL;
    NEW.sent_for := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER note_creditor_report BEFORE INSERT OR UPDATE ON creditor_reports FOR EACH ROW EXECUTE FUNCTION app.note_creditor_report();

CALL app.secure('creditor_reports');
-- The Director writes and sends (question 431); nobody else of the team reads a draft.
CREATE POLICY director_read ON creditor_reports FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) = 'DIRECTOR');
CREATE POLICY director_add ON creditor_reports FOR INSERT TO legarec_staff WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR');
CREATE POLICY director_write ON creditor_reports FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND status = 'DRAFT') WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR');
GRANT SELECT (id, creditor_id, month, synthesis, actions, attention, recommendations, status, version, updated_by, updated_at, sent_by, sent_for, sent_at, created_at),
  INSERT (creditor_id, month, synthesis, actions, attention, recommendations),
  UPDATE (synthesis, actions, attention, recommendations, status)
  ON creditor_reports TO legarec_staff;
-- The worker reads a report once sent, to write it into the monthly report of the creditor's space.
CREATE POLICY worker_sent ON creditor_reports FOR SELECT TO legarec_worker USING (status = 'SENT');
GRANT SELECT (id, creditor_id, month, synthesis, actions, attention, recommendations, status, sent_at) ON creditor_reports TO legarec_worker;

-- The proposals of the assistant for a written report: kept with the comments of the reports (same journal, same
-- budget), tied to their report. A month, of one creditor.
ALTER TABLE ai_report_comments ADD COLUMN report_id uuid REFERENCES creditor_reports (id);
ALTER TABLE ai_report_comments ADD CONSTRAINT ai_report_comments_report CHECK (report_id IS NULL OR (period = 'month' AND creditor_id IS NOT NULL));
CREATE INDEX ai_report_comments_report ON ai_report_comments (report_id) WHERE report_id IS NOT NULL;
GRANT SELECT (report_id) ON ai_report_comments TO legarec_staff, legarec_worker, legarec_definer;
GRANT INSERT (report_id) ON ai_report_comments TO legarec_worker;

-- The journal names them « Rapport rédigé au créancier »; the rest of its lines unchanged (as 20261207060000 and 20261207141500).
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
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
    UNION ALL
    SELECT r.id, r.created_at::timestamptz, CASE WHEN r.report_id IS NULL THEN 'REPORT_COMMENT' ELSE 'CREDITOR_REPORT' END, r.outcome::text,
      r.decision::text, r.model, r.prompt_version, r.input_summary, r.input_tokens, r.output_tokens, r.cost_micro,
      (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = coalesce(r.decided_by, r.asked_by)),
      NULL::text
    FROM public.ai_report_comments r
  ) j
  ORDER BY j.created_at DESC, j.id DESC
  LIMIT least(greatest(page_size, 1), 100) OFFSET greatest(skip, 0);
END
$$;
CREATE OR REPLACE FUNCTION app.ai_journal_export()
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
    UNION ALL
    SELECT r.id, r.created_at::timestamptz, CASE WHEN r.report_id IS NULL THEN 'REPORT_COMMENT' ELSE 'CREDITOR_REPORT' END, r.outcome::text,
      r.decision::text, r.model, r.prompt_version, r.input_summary, r.input_tokens, r.output_tokens, r.cost_micro,
      (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = coalesce(r.decided_by, r.asked_by)),
      NULL::text
    FROM public.ai_report_comments r
  ) j
  ORDER BY j.created_at DESC, j.id DESC;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
