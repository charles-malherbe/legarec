-- The notes of the former follow-up (Airtable) written in the history of their case, for the creditor, on their own day
-- (30/12/2026). The Director imports them for the cases of everyone, as `app.assign_cases` hands them over; the history
-- stays append-only, and a note never goes to a case forgotten nor to a day to come.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.import_case_note(target uuid, title text, detail text, noted_on date) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  owner public.cases.creditor_id%TYPE;
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' AND (app.setting('acting_for') IS DISTINCT FROM 'ADMINISTRATIVE' OR app.on_behalf_of() IS NULL) THEN
    RAISE EXCEPTION 'import refused' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF noted_on IS NULL OR noted_on > (now() AT TIME ZONE 'Europe/Paris')::date THEN
    RETURN false;
  END IF;
  SELECT c.creditor_id INTO owner FROM public.cases c WHERE c.id = target AND app.can_read_case(c.officer_id) AND app.case_writable(c.id);
  IF owner IS NULL THEN
    RETURN false;
  END IF;
  -- Noon in Paris: the day alone is known.
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id, visible_to_creditor, occurred_at)
  VALUES (target, owner, 'CASE_NOTE', title, detail, 'info', app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of(), true,
    least((noted_on + time '12:00') AT TIME ZONE 'Europe/Paris', now()));
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app.import_case_note(uuid, text, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.import_case_note(uuid, text, text, date) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
