-- Templates of billing hidden by the firm (DECISIONS.md, 03/12/2026): kept with their versions, out of the list in service
-- and of the choices of Facturation, shown again at will. The monthly commission invoice is never hidden.

CREATE TABLE hidden_templates (
  code text PRIMARY KEY CHECK (code IN ('fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention')),
  hidden_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  hidden_at timestamptz(3) NOT NULL DEFAULT now()
);

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, INSERT (code, hidden_by, on_behalf_of_id), DELETE ON hidden_templates TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Hidden or shown again by the Director or the manager, as a template is added or removed; refused if it is so already.
CREATE FUNCTION app.hide_template(wanted_code text, hide boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  PERFORM app.template_editor();
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  IF hide THEN
    INSERT INTO public.hidden_templates (code, hidden_by, on_behalf_of_id) VALUES (wanted_code, app.user_id(), app.on_behalf_of())
    ON CONFLICT (code) DO NOTHING;
  ELSE
    DELETE FROM public.hidden_templates t WHERE t.code = wanted_code;
  END IF;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.log(CASE WHEN hide THEN 'TEMPLATE_HIDDEN' ELSE 'TEMPLATE_SHOWN' END, NULL, NULL, '{}');
END
$$;
GRANT EXECUTE ON FUNCTION app.hide_template(text, boolean) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CALL app.secure('hidden_templates');
CREATE POLICY definer_all ON hidden_templates TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY staff_read ON hidden_templates FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (code, hidden_by, on_behalf_of_id, hidden_at) ON hidden_templates TO legarec_staff;
