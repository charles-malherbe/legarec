-- An incoming call told by the extension of a colleague (26/12/2026): with the licence of 4 extensions, the API of 3CX says
-- nothing, but its application on the computer starts Legarec with the number that rings. Answered there, the call is noted
-- as received, by whoever answered it: noted as placed, it would count in the caps of calls to the debtor.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- True when the call is noted. The same rules as a call placed from the case: a case one acts on, still open. Answered twice
-- within two minutes, or already noted by the worker, it is the same call.
CREATE FUNCTION app.note_incoming_call(target uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  holder uuid;
  creditor uuid;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.officer_id, c.creditor_id INTO holder, creditor FROM public.cases c
  WHERE c.id = target AND c.closed_on IS NULL AND c.anonymized_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF app.can_act_on_case(holder) IS NOT TRUE THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.calls l WHERE l.case_id = target AND l.direction = 'INBOUND' AND l.taken_by = app.user_id()
    AND l.started_at > now() - interval '2 minutes') THEN
    RETURN false;
  END IF;
  INSERT INTO public.calls (case_id, creditor_id, direction, taken_by) VALUES (target, creditor, 'INBOUND', app.user_id()) RETURNING id INTO made;
  UPDATE public.calls SET seen_at = now(), answered_at = now() WHERE id = made;
  RETURN true;
END
$$;
GRANT EXECUTE ON FUNCTION app.note_incoming_call(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
