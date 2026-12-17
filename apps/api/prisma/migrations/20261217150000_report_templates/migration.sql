-- Templates of the reports (17/12/2026, « Créer modèle grâce à l'IA pour Génération pdf sur la page Rapport exportation
-- Excel sur la page rapport »): which parts the PDF of Rapports prints and in which order, which sheets and columns its
-- Excel file holds, a name and a default period. Codes of the closed catalogue of `packages/contracts` (reportTemplates.ts)
-- only, checked by the API; the firm's, shared by whoever reads the reports. Written by hand, or proposed by the assistant
-- from one sentence (the proposal is never saved without a click).
CREATE TABLE report_templates (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80 AND name !~ '[\r\n]'),
  period text NOT NULL CHECK (period IN ('month', 'quarter', 'year')),
  -- Question 471: the aged balance, the plans that run and the comparison with the previous period too.
  sections text[] NOT NULL CHECK (cardinality(sections) BETWEEN 1 AND 8
    AND sections <@ ARRAY['KEY_FIGURES', 'COMMENT', 'AMOUNTS', 'OUTCOMES', 'TEAM', 'AGED_BALANCE', 'PAYMENT_PLANS', 'COMPARISON']::text[]),
  sheets jsonb NOT NULL CHECK (jsonb_typeof(sheets) = 'array' AND jsonb_array_length(sheets) BETWEEN 1 AND 7 AND octet_length(sheets::text) <= 8000),
  created_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX report_templates_created_by ON report_templates (created_by);
CREATE INDEX report_templates_updated_by ON report_templates (updated_by);
CALL app.secure('report_templates');
-- Read and added by whoever reads the reports (never the Developer); changed or removed by its author, the Director or the
-- manager, as PostgreSQL knows them.
CREATE POLICY staff_read ON report_templates FOR SELECT TO legarec_staff
  USING ((SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
CREATE POLICY staff_add ON report_templates FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
    AND created_by = (SELECT app.user_id()) AND updated_by = (SELECT app.user_id()));
CREATE POLICY staff_change ON report_templates FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER')
    OR ((SELECT app.staff_role())::text = 'CLAIMS_OFFICER' AND created_by = (SELECT app.user_id())))
  WITH CHECK ((SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
CREATE POLICY staff_remove ON report_templates FOR DELETE TO legarec_staff
  USING ((SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER')
    OR ((SELECT app.staff_role())::text = 'CLAIMS_OFFICER' AND created_by = (SELECT app.user_id())));
GRANT SELECT (id, name, period, sections, sheets, created_by, created_at, updated_by, updated_at),
  INSERT (name, period, sections, sheets), UPDATE (name, period, sections, sheets), DELETE
  ON report_templates TO legarec_staff;
-- Who changed it last, and when: from the session, never from the request.
CREATE FUNCTION app.note_report_template_change() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.updated_by := app.user_id();
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER note_report_template_change BEFORE UPDATE ON report_templates FOR EACH ROW EXECUTE FUNCTION app.note_report_template_change();

-- « Générer le PDF » with a template: its identifier only, read again by the worker with the rights of whoever asked. A
-- template removed meanwhile: no PDF (`NOT_AVAILABLE`). No key: the request lives a few seconds, and a template may go.
ALTER TABLE report_pdfs ADD COLUMN template_id uuid;
GRANT SELECT (template_id), INSERT (template_id) ON report_pdfs TO legarec_staff;
GRANT SELECT (template_id) ON report_pdfs TO legarec_worker;

-- A scheduled report may take a template: a template in use by one cannot be removed (the key refuses it).
ALTER TABLE scheduled_reports ADD COLUMN template_id uuid REFERENCES report_templates (id);
CREATE INDEX scheduled_reports_template ON scheduled_reports (template_id) WHERE template_id IS NOT NULL;
GRANT INSERT (template_id), UPDATE (template_id) ON scheduled_reports TO legarec_staff;
GRANT SELECT (template_id) ON scheduled_reports TO legarec_staff;

-- The sentence typed to ask the assistant: kept until the worker read it (a task carries identifiers only), then removed
-- by it; a day at most otherwise. Never in the journal.
CREATE TABLE report_template_asks (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  request text NOT NULL CHECK (length(request) BETWEEN 1 AND 500),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX report_template_asks_asked_by ON report_template_asks (asked_by);
CALL app.secure('report_template_asks');
CREATE POLICY staff_own ON report_template_asks TO legarec_staff
  USING (asked_by = (SELECT app.user_id()))
  WITH CHECK (asked_by = (SELECT app.user_id()) AND (SELECT app.staff_role())::text IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
GRANT SELECT (id, asked_by, created_at), INSERT (request), DELETE ON report_template_asks TO legarec_staff;
CREATE POLICY worker_all ON report_template_asks TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, asked_by, request, created_at), DELETE ON report_template_asks TO legarec_worker;
CREATE POLICY retention_purge ON report_template_asks FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 day');
CREATE POLICY retention_read ON report_template_asks FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON report_template_asks TO legarec_retention;

-- The proposals of the assistant for a template: kept with the comments of the reports (same journal, same budget, same
-- purge at one year), tied to the request by its identifier (the request itself is gone). Neither a period nor a creditor
-- is asked: the period is that of the proposal, when there is one.
ALTER TABLE ai_report_comments ADD COLUMN ask_id uuid;
ALTER TABLE ai_report_comments ALTER COLUMN period DROP NOT NULL;
ALTER TABLE ai_report_comments ADD CONSTRAINT ai_report_comments_ask
  CHECK (CASE WHEN ask_id IS NULL THEN period IS NOT NULL ELSE report_id IS NULL AND creditor_id IS NULL END);
CREATE UNIQUE INDEX ai_report_comments_ask ON ai_report_comments (ask_id) WHERE ask_id IS NOT NULL;
GRANT SELECT (ask_id) ON ai_report_comments TO legarec_staff, legarec_worker, legarec_definer;
GRANT INSERT (ask_id) ON ai_report_comments TO legarec_worker;

-- The journal names them « Modèle de rapport »; the rest of its lines unchanged (as 20261209170000).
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
    SELECT r.id, r.created_at::timestamptz,
      CASE WHEN r.ask_id IS NOT NULL THEN 'REPORT_TEMPLATE' WHEN r.report_id IS NULL THEN 'REPORT_COMMENT' ELSE 'CREDITOR_REPORT' END, r.outcome::text,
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
    SELECT r.id, r.created_at::timestamptz,
      CASE WHEN r.ask_id IS NOT NULL THEN 'REPORT_TEMPLATE' WHEN r.report_id IS NULL THEN 'REPORT_COMMENT' ELSE 'CREDITOR_REPORT' END, r.outcome::text,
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
