-- Nobody changes their own name (request of 11/12/2026): whoever administers the office corrects it,
-- and the Directors, whom nobody else may change, correct theirs in « Comptes utilisateurs ».
REVOKE UPDATE (first_name, last_name) ON users FROM legarec_staff;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.change_member(target uuid, first text, last text, address citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  SELECT id, role, email, anonymized_at INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.anonymized_at IS NOT NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.administers_office()
    OR (target = app.user_id() AND account.role <> 'DIRECTOR')
    OR (account.role = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR')
    OR (account.role = 'CREDITOR' AND app.staff_role() = 'DEVELOPER')
    OR (account.role <> 'CREDITOR' AND address <> account.email) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users SET first_name = first, last_name = last, email = address WHERE id = target;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
