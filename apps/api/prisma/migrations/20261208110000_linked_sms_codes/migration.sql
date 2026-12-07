-- An SMS of an unknown number, linked to a case by hand afterwards (`app.link_sms`), is read again by the worker without
-- the access code of the debtor of that case (security review, lot I, question 270; 07/12/2026): when it arrived, nobody
-- knew whose code to take out. For the worker alone, which reads and opens the codes: the text of a received message
-- replaced by the same text without them. A message the team wrote never changes.

GRANT UPDATE (text) ON exchanges TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.mask_received_text(target uuid, clean text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  changed integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR clean IS NULL OR length(clean) > 100000 THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.exchanges SET text = clean WHERE id = target AND direction = 'IN';
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed > 0;
END
$$;
REVOKE ALL ON FUNCTION app.mask_received_text(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.mask_received_text(uuid, text) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
