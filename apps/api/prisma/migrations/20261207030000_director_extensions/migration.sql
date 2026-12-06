-- The telephone extension of a member (DECISIONS.md, 06/12/2026): the technical settings are the Developer's and the
-- Director's, so the Director sets it too, as the Developer does on their behalf.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.set_extension(target uuid, wanted text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' AND (app.staff_role() IS DISTINCT FROM 'DEVELOPER' OR NOT app.acts_as_director('TECHNICAL')) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users SET extension = wanted WHERE id = target AND role <> 'CREDITOR' AND status = 'ACTIVE';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
