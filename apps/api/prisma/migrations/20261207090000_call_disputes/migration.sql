-- A dispute said on the phone (lot T, 06/12/2026): the sheet of a call qualified « Litige » with « Suspendre les relances
-- automatiques le temps de l'analyse » checked puts the case in dispute, in the transaction of the sheet, but a case
-- already in dispute, in litigation or closed, as a contestation from the debtor portal does (app.debtor_message). One
-- line of the history says it, with the reason chosen in the sheet: one of CALL_DISPUTE_REASONS (packages/contracts),
-- checked again here, since the history never takes a text typed. « Annuler » of the toast takes it back with the sheet:
-- the status the case had is kept on the call until then.
ALTER TABLE calls ADD COLUMN status_before_dispute case_status;
ALTER TABLE calls ADD CONSTRAINT calls_status_before_dispute CHECK (
  status_before_dispute IS NULL
  OR (outcome IS NOT DISTINCT FROM 'DISPUTE' AND status_before_dispute NOT IN ('DISPUTE', 'LITIGATION', 'SETTLED', 'LOST'))
);

-- Written by the two functions below alone, on a sheet « Litige » of the caller; neither the team nor the worker reads it.
GRANT SELECT (outcome, qualified_at, status_before_dispute), UPDATE (status_before_dispute) ON calls TO legarec_definer;
CREATE POLICY definer_dispute ON calls FOR UPDATE TO legarec_definer USING (outcome = 'DISPUTE') WITH CHECK (outcome = 'DISPUTE');
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The sheet « Litige » the caller has just written, on a case they act on: the case in dispute, said in its history.
CREATE FUNCTION app.dispute_by_call(wanted uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF reason IS NULL OR reason NOT IN ('Marchandise ou prestation non conforme', 'Montant erroné', 'Facture non reçue', 'Avoir en attente', 'Autre motif') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.closed_on, c.anonymized_at, app.can_act_on_case(c.officer_id) AS may INTO held
  FROM public.calls l JOIN public.cases c ON c.id = l.case_id
  WHERE l.id = wanted AND l.taken_by = app.user_id() AND l.outcome = 'DISPUTE' AND l.status_before_dispute IS NULL
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF held.closed_on IS NOT NULL OR held.anonymized_at IS NOT NULL THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF held.status IN ('DISPUTE', 'LITIGATION', 'SETTLED', 'LOST') THEN
    RETURN;
  END IF;
  UPDATE public.cases c SET status = 'DISPUTE', version = c.version + 1 WHERE c.id = held.id;
  UPDATE public.calls l SET status_before_dispute = held.status WHERE l.id = wanted;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (held.id, held.creditor_id, 'CALL_DISPUTE', 'Passage en litige', reason, 'warning', app.actor_kind(), app.actor_id(), app.actor_label(),
    app.on_behalf_of());
END
$$;

-- « Annuler » of the sheet, before it is emptied: the case gets its status back if it is still in dispute by this sheet
-- alone, with neither a contestation of the debtor nor another sheet « Litige » since. Nothing for a sheet that changed
-- nothing.
CREATE FUNCTION app.undo_call_dispute(wanted uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.anonymized_at, l.status_before_dispute AS before, l.qualified_at, app.can_act_on_case(c.officer_id) AS may
  INTO held
  FROM public.calls l JOIN public.cases c ON c.id = l.case_id
  WHERE l.id = wanted AND l.taken_by = app.user_id()
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF held.before IS NULL THEN
    RETURN;
  END IF;
  IF held.anonymized_at IS NOT NULL THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.calls l SET status_before_dispute = NULL WHERE l.id = wanted;
  IF held.status = 'DISPUTE'
    AND NOT EXISTS (SELECT 1 FROM public.portal_messages m
      WHERE m.case_id = held.id AND m.request_kind = 'DISPUTE' AND m.created_at >= held.qualified_at)
    AND NOT EXISTS (SELECT 1 FROM public.calls o
      WHERE o.case_id = held.id AND o.id <> wanted AND o.outcome = 'DISPUTE' AND o.qualified_at >= held.qualified_at) THEN
    UPDATE public.cases c SET status = held.before, version = c.version + 1 WHERE c.id = held.id;
    INSERT INTO public.case_events (case_id, creditor_id, kind, title, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
    VALUES (held.id, held.creditor_id, 'CALL_DISPUTE_UNDONE', 'Passage en litige annulé', 'neutral', app.actor_kind(), app.actor_id(),
      app.actor_label(), app.on_behalf_of());
  END IF;
END
$$;
REVOKE ALL ON FUNCTION app.dispute_by_call(uuid, text), app.undo_call_dispute(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.dispute_by_call(uuid, text), app.undo_call_dispute(uuid) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
