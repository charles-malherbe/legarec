-- Accounts corrected from Paramètres du cabinet › Comptes utilisateurs (DECISIONS.md, 03/12/2026): first and last name of
-- any account, address of a creditor's account only (a staff address is its OVH mailbox).

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- By whoever administers the accounts: the Director's by the Director alone, those of the creditors never by the Developer.
CREATE FUNCTION app.change_member(target uuid, first text, last text, address citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  SELECT id, role, email, anonymized_at INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.anonymized_at IS NOT NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE')
    OR (account.role = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR')
    OR (account.role = 'CREDITOR' AND app.staff_role() = 'DEVELOPER')
    OR (account.role <> 'CREDITOR' AND address <> account.email) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users SET first_name = first, last_name = last, email = address WHERE id = target;
END
$$;
GRANT EXECUTE ON FUNCTION app.change_member(uuid, text, text, citext) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
