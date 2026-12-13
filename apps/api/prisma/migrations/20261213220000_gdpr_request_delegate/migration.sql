-- The registry of the RGPD (13/12/2026, recommended choice taken by default): a request of a debtor about their data is
-- recorded by whoever acts on the case, the Developer under the administrative delegation too, on the cases he acts on for
-- the Director as the Responsable du recouvrement does (question 410: without an officer, of the officers and of the
-- manager; never a case of a Director). The request, the event of the case and the audit name him and, on behalf of, the
-- Director (app.on_behalf_of()). The erasure stays the Director's alone (question 248).
--
-- As before (migration 20261126110000_gdpr), but the case is checked here instead of by app.money_case, which still refuses
-- the Developer for the payments and the plans it guards, and is left as it is. Same rule (app.can_act_on_case, which
-- opens to the Developer only what app.reads_as_delegate gives him), same refusals (42501 for whoever does not act on the
-- case, LG409 on an anonymized one). No lock of the money of the case: a request moves none.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.gdpr_request(target uuid, wanted gdpr_kind, wanted_origin text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  made uuid;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.creditor_id, c.debtor_id INTO held FROM public.cases c WHERE c.id = target AND app.can_act_on_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT app.case_writable(target) THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.gdpr_requests (case_id, creditor_id, debtor_id, kind, origin, received_on, due_on, created_by, on_behalf_of_id)
  VALUES (target, held.creditor_id, held.debtor_id, wanted, btrim(wanted_origin), today, (today + interval '1 month')::date, app.user_id(), app.on_behalf_of())
  RETURNING id INTO made;
  PERFORM app.add_case_event(target, 'GDPR_REQUEST', 'Demande RGPD enregistrée', NULL, 'info', false);
  PERFORM app.log('GDPR_REQUEST_ADDED', 'gdpr_request', made, '{}'::jsonb);
  RETURN made;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
