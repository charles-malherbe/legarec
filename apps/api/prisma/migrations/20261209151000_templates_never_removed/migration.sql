-- No template is removed, every template may be hidden (question 290, answer of the user, 07/12/2026). The commission
-- invoice and the formal notice may now be hidden too; a hidden template is offered neither to send nor to generate by
-- hand, and what sends it on its own (the automatic reminders, the scenarios, the remittances) keeps using it.
-- The templates removed before are hidden instead, with whoever removed them: nothing is lost, and they can be shown again.
-- A template of the firm whose name a template in service has taken since stays as it was (two templates in service never
-- share a name). The audit log keeps its « Modèle supprimé » lines, as any history.

ALTER TABLE hidden_templates DROP CONSTRAINT hidden_templates_code_check;
ALTER TABLE hidden_templates ADD CONSTRAINT hidden_templates_code_check CHECK (
  code ~ '^perso-[0-9a-f]{12}$'
  OR code IN ('amiable', 'ferme', 'demeure', 'echeancier', 'attestation', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms',
    'fac-com', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention')
);

INSERT INTO hidden_templates (code, hidden_by, on_behalf_of_id, hidden_at)
SELECT r.code, r.removed_by, r.on_behalf_of_id, r.removed_at FROM removed_templates r
ON CONFLICT (code) DO NOTHING;
DROP TABLE removed_templates;

-- The firm's own, the most recent first for a name removed twice.
DO $$
DECLARE
  removed record;
BEGIN
  FOR removed IN SELECT t.id, t.code, t.name, t.removed_by, t.removed_at FROM custom_templates t WHERE t.removed_at IS NOT NULL ORDER BY t.removed_at DESC LOOP
    IF NOT EXISTS (SELECT 1 FROM custom_templates o WHERE lower(o.name) = lower(removed.name) AND o.removed_at IS NULL) THEN
      UPDATE custom_templates SET removed_at = NULL, removed_by = NULL WHERE id = removed.id;
      INSERT INTO hidden_templates (code, hidden_by, hidden_at) VALUES (removed.code, removed.removed_by, removed.removed_at) ON CONFLICT (code) DO NOTHING;
    END IF;
  END LOOP;
END
$$;

DROP FUNCTION app.remove_template(text);
REVOKE UPDATE (removed_at, removed_by) ON custom_templates FROM legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Hidden or shown again by whoever validates templates; refused if it is so already, or if it is not in service.
CREATE OR REPLACE FUNCTION app.hide_template(wanted_code text, hide boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  IF EXISTS (SELECT 1 FROM public.custom_templates t WHERE t.code = wanted_code AND t.removed_at IS NOT NULL) THEN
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
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
