-- Show, change, hide or remove each template (DECISIONS.md, 05/12/2026). Every template may now be hidden but those a
-- mandatory sending needs (the commission invoice, the formal notice); the firm's own and those of the catalogue used by hand
-- only are removed logically, their versions and the documents written from them kept. Hiding and removing take the rights
-- of the validation of templates: the Director, or the holder of the administrative delegation (app.administers_office).

ALTER TABLE hidden_templates DROP CONSTRAINT hidden_templates_code_check;
ALTER TABLE hidden_templates ADD CONSTRAINT hidden_templates_code_check CHECK (
  code NOT IN ('fac-com', 'demeure')
  AND (
    code ~ '^perso-[0-9a-f]{12}$'
    OR code IN ('amiable', 'ferme', 'echeancier', 'attestation', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms',
      'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention')
  )
);

-- Templates of the catalogue removed by the firm: those no automatic reminder, scenario or mandatory sending uses.
CREATE TABLE removed_templates (
  code text PRIMARY KEY CHECK (code IN ('echeancier', 'attestation', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention')),
  removed_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  removed_at timestamptz(3) NOT NULL DEFAULT now()
);

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, INSERT (code, removed_by, on_behalf_of_id) ON removed_templates TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Hidden or shown again by whoever validates templates; refused if it is so already, or if the template is removed.
CREATE OR REPLACE FUNCTION app.hide_template(wanted_code text, hide boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  IF EXISTS (SELECT 1 FROM public.removed_templates r WHERE r.code = wanted_code)
    OR EXISTS (SELECT 1 FROM public.custom_templates t WHERE t.code = wanted_code AND t.removed_at IS NOT NULL) THEN
    PERFORM app.refuse('LG404');
  END IF;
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

-- Removed logically by whoever validates templates: the firm's own, or one of the catalogue used by hand only (the table
-- refuses the others). A version that waited for validation is cancelled; the rest stays for the record.
CREATE OR REPLACE FUNCTION app.remove_template(wanted_code text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed uuid;
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  IF wanted_code ~ '^perso-[0-9a-f]{12}$' THEN
    UPDATE public.custom_templates t SET removed_at = now(), removed_by = app.user_id()
    WHERE t.code = wanted_code AND t.removed_at IS NULL RETURNING t.id INTO removed;
    IF removed IS NULL THEN
      PERFORM app.refuse('LG404');
    END IF;
  ELSIF wanted_code IN ('echeancier', 'attestation', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention') THEN
    INSERT INTO public.removed_templates (code, removed_by, on_behalf_of_id) VALUES (wanted_code, app.user_id(), app.on_behalf_of())
    ON CONFLICT (code) DO NOTHING;
    IF NOT FOUND THEN
      PERFORM app.refuse('LG404');
    END IF;
  ELSE
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.template_versions v SET state = 'CANCELLED', updated_at = now() WHERE v.template_code = wanted_code AND v.state IN ('IMPORTED', 'RESTORED', 'WAITING');
  PERFORM app.log('TEMPLATE_REMOVED', CASE WHEN removed IS NULL THEN NULL ELSE 'custom_template' END, removed, '{}');
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CALL app.secure('removed_templates');
CREATE POLICY definer_all ON removed_templates TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY staff_read ON removed_templates FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (code, removed_by, on_behalf_of_id, removed_at) ON removed_templates TO legarec_staff;
