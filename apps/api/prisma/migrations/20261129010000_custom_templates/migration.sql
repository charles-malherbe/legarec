-- Templates added by the firm, beside the catalogue of the contracts (DECISIONS.md, 29/11/2026). Their versions are those of
-- template_versions, imported, submitted and published as any other. A removed template is kept, hidden, with its versions.

CREATE TABLE custom_templates (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- « perso- » and 12 hexadecimal digits: never one of the catalogue, whose codes are words.
  code text NOT NULL UNIQUE CHECK (code ~ '^perso-[0-9a-f]{12}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 80 AND name = btrim(name)),
  kind text NOT NULL CHECK (kind IN ('LETTER', 'EMAIL', 'SMS')),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  removed_at timestamptz(3),
  removed_by uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT custom_templates_removed CHECK ((removed_at IS NULL) = (removed_by IS NULL))
);
-- Two templates in service never share a name.
CREATE UNIQUE INDEX custom_templates_name ON custom_templates (lower(name)) WHERE removed_at IS NULL;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, INSERT (id, code, name, kind, created_by, on_behalf_of_id), UPDATE (removed_at, removed_by) ON custom_templates TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Added by the Director or the manager; the code is drawn here.
CREATE FUNCTION app.add_template(wanted_name text, wanted_kind text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  added uuid := app.uuid_v7();
  drawn text := 'perso-' || substr(md5(added::text || clock_timestamp()::text), 1, 12);
BEGIN
  PERFORM app.template_editor();
  IF EXISTS (SELECT 1 FROM public.custom_templates t WHERE lower(t.name) = lower(btrim(wanted_name)) AND t.removed_at IS NULL) THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.custom_templates (id, code, name, kind, created_by, on_behalf_of_id)
  VALUES (added, drawn, btrim(wanted_name), wanted_kind, app.user_id(), app.on_behalf_of());
  PERFORM app.log('TEMPLATE_ADDED', 'custom_template', added, '{}');
  RETURN drawn;
END
$$;

-- Removed by the Director or the manager: a version that waited for validation is cancelled, the rest stays for the record.
CREATE FUNCTION app.remove_template(wanted_code text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found uuid;
BEGIN
  PERFORM app.template_editor();
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  UPDATE public.custom_templates t SET removed_at = now(), removed_by = app.user_id()
  WHERE t.code = wanted_code AND t.removed_at IS NULL RETURNING t.id INTO found;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  UPDATE public.template_versions v SET state = 'CANCELLED', updated_at = now() WHERE v.template_code = wanted_code AND v.state IN ('IMPORTED', 'RESTORED', 'WAITING');
  PERFORM app.log('TEMPLATE_REMOVED', 'custom_template', found, '{}');
END
$$;
GRANT EXECUTE ON FUNCTION app.add_template(text, text), app.remove_template(text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CALL app.secure('custom_templates');
CREATE POLICY definer_all ON custom_templates TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY staff_read ON custom_templates FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (id, code, name, kind, created_by, on_behalf_of_id, removed_at, removed_by, created_at) ON custom_templates TO legarec_staff;
