-- A billing template of the catalogue can be removed (03/12/2026): no sending uses it, only Facturation › Créer depuis un
-- modèle. Those of the reminders and the letters stay (the scenarios and Rédiger un courrier send them). A removed template
-- is kept for the record with its versions; a version that waited for validation is cancelled.
CREATE TABLE catalogue_template_removals (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  code text NOT NULL UNIQUE CHECK (code IN ('fac-com', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention')),
  removed_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  removed_at timestamptz(3) NOT NULL DEFAULT now()
);

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, INSERT (id, code, removed_by, on_behalf_of_id) ON catalogue_template_removals TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Removed by the Director or the manager, as a template added by the firm.
CREATE FUNCTION app.remove_catalogue_template(wanted_code text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed uuid := app.uuid_v7();
BEGIN
  PERFORM app.template_editor();
  IF wanted_code NOT IN ('fac-com', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention') THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  IF EXISTS (SELECT 1 FROM public.catalogue_template_removals r WHERE r.code = wanted_code) THEN
    PERFORM app.refuse('LG404');
  END IF;
  INSERT INTO public.catalogue_template_removals (id, code, removed_by, on_behalf_of_id) VALUES (removed, wanted_code, app.user_id(), app.on_behalf_of());
  UPDATE public.template_versions v SET state = 'CANCELLED', updated_at = now() WHERE v.template_code = wanted_code AND v.state IN ('IMPORTED', 'RESTORED', 'WAITING');
  PERFORM app.log('TEMPLATE_REMOVED', 'catalogue_template', removed, '{}');
END
$$;
GRANT EXECUTE ON FUNCTION app.remove_catalogue_template(text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CALL app.secure('catalogue_template_removals');
CREATE POLICY definer_all ON catalogue_template_removals TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY staff_read ON catalogue_template_removals FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (id, code, removed_by, on_behalf_of_id, removed_at) ON catalogue_template_removals TO legarec_staff;
