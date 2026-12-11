-- The personal mobile of a collaborator (asked by the user on 11/12/2026). Personal data: seen by the collaborator, the
-- Directors and the Responsable du recouvrement only, never by a colleague, a creditor or a debtor; written by the
-- collaborator alone, through the functions below (no column granted to the staff).
ALTER TABLE users ADD COLUMN personal_mobile text CHECK (personal_mobile ~ '^\+[1-9][0-9]{6,14}$');
GRANT SELECT (personal_mobile), UPDATE (personal_mobile) ON users TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- One's own number, and every number of the staff to a Director or the Responsable du recouvrement.
CREATE FUNCTION app.personal_mobiles() RETURNS TABLE (user_id uuid, mobile text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.id, u.personal_mobile FROM public.users u
  WHERE u.personal_mobile IS NOT NULL AND u.role <> 'CREDITOR' AND app.staff_role() IS NOT NULL
    AND (u.id = app.user_id() OR app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER'))
$$;
-- The collaborator writes their own number (NULL removes it); true when it changed.
CREATE FUNCTION app.set_personal_mobile(wanted text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  changed integer;
BEGIN
  IF app.staff_role() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users SET personal_mobile = wanted WHERE id = app.user_id() AND personal_mobile IS DISTINCT FROM wanted;
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed > 0;
END
$$;
REVOKE ALL ON FUNCTION app.personal_mobiles(), app.set_personal_mobile(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.personal_mobiles(), app.set_personal_mobile(text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
-- Gone with the account: a disabled or anonymized account keeps no number, whoever disables it (as the mobile of the
-- alerts did, 04/12/2026). A trigger of the table, as app.forget_creditor_requests(): no right given to anyone.
CREATE FUNCTION app.forget_personal_mobile() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'DISABLED' OR NEW.anonymized_at IS NOT NULL THEN
    NEW.personal_mobile := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER forget_personal_mobile BEFORE UPDATE OF status, anonymized_at ON users
  FOR EACH ROW EXECUTE FUNCTION app.forget_personal_mobile();
