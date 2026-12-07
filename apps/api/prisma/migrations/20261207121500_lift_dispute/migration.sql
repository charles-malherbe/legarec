-- « Lever le litige » (question 305, 07/12/2026): whoever acts on a case in dispute gives it back to the amicable
-- collection, with one reason of a closed list (DISPUTE_LIFT_REASONS, packages/contracts), checked again here since the
-- history never takes a text typed. The case goes back to « En relance » (REMINDER) and its reminders resume by the
-- scenario. A litigation is not lifted here, nor a closed case.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.lift_dispute(wanted uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF reason IS NULL OR reason NOT IN ('Contestation non fondée', 'Avoir reçu du créancier', 'Accord trouvé avec le débiteur') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.closed_on, c.anonymized_at, app.can_act_on_case(c.officer_id) AS may INTO held
  FROM public.cases c
  WHERE c.id = wanted
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Closed, anonymized, or no longer in dispute since the confirmation: nothing is done.
  IF held.closed_on IS NOT NULL OR held.anonymized_at IS NOT NULL OR held.status <> 'DISPUTE' THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.cases c SET status = 'REMINDER', version = c.version + 1 WHERE c.id = held.id;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (held.id, held.creditor_id, 'DISPUTE_LIFTED', 'Litige levé', reason, 'success', app.actor_kind(), app.actor_id(), app.actor_label(),
    app.on_behalf_of());
END
$$;

REVOKE ALL ON FUNCTION app.lift_dispute(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lift_dispute(uuid, text) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
