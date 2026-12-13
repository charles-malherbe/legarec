-- The templates the firm added are removed again (request of the user, 13/12/2026: « Permettre de supprimer un modèle de
-- documents »). It changes, for them alone, the answer to question 290 (07/12/2026: « aucun modèle ne se supprime, tout
-- modèle se masque »): those of the catalogue are still hidden, never removed. Removed logically, by whoever validates
-- templates (the Director, or the holder of the administrative delegation, as for hiding): the template leaves the list and
-- every choice; its versions, the history and the documents written from it stay; a version waiting for validation is
-- cancelled; it is hidden no more, and its name may be taken again by a new template (the unique index on the name counts
-- the templates in service only). No reminder scenario names a template (a step has a day, a channel, a title and a switch),
-- and the automatic reminders use those of the catalogue only: nothing else keeps a template of the firm.

GRANT UPDATE (removed_at, removed_by) ON custom_templates TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.remove_template(wanted_code text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed uuid;
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || wanted_code, 0));
  -- The firm's own only: a template of the catalogue has no row here, and is refused as one unknown.
  UPDATE public.custom_templates t SET removed_at = now(), removed_by = app.user_id()
  WHERE t.code = wanted_code AND t.removed_at IS NULL RETURNING t.id INTO removed;
  IF removed IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  UPDATE public.template_versions v SET state = 'CANCELLED', updated_at = now()
  WHERE v.template_code = wanted_code AND v.state IN ('IMPORTED', 'RESTORED', 'WAITING');
  DELETE FROM public.hidden_templates h WHERE h.code = wanted_code;
  -- Without content: neither its name nor its text.
  PERFORM app.log('TEMPLATE_REMOVED', 'custom_template', removed, '{}');
END
$$;
REVOKE ALL ON FUNCTION app.remove_template(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remove_template(text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
