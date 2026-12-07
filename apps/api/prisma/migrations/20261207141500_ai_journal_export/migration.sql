-- The journal of the assistant as a file (07/12/2026, question 178): asked by the user on 07/12, this goes back on « pas
-- d'export » of 26/11/2026. Every line it keeps (a year at most, `legarec_retention`), with the columns of the screen:
-- never the suggestion nor the text sent, the reference of a case for whoever may read it. The Director and the
-- Developer only, as the screen. Its lines are those of app.ai_journal, without the pages: both change together.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.ai_journal_export()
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
    SELECT r.id, r.created_at::timestamptz, 'REPORT_COMMENT', r.outcome::text, r.decision::text, r.model, r.prompt_version, r.input_summary,
      r.input_tokens, r.output_tokens, r.cost_micro,
      (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = coalesce(r.decided_by, r.asked_by)),
      NULL::text
    FROM public.ai_report_comments r
  ) j
  ORDER BY j.created_at DESC, j.id DESC;
END
$$;
GRANT EXECUTE ON FUNCTION app.ai_journal_export() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
