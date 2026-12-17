-- « Changer son propre rôle » (demande de l'utilisateur du 17/12/2026, option retenue : « Vrai changement, Directeur
-- seul »). A Director, acting in their own name, becomes Responsable du recouvrement, Gestionnaire de créances or
-- Développeur, after a proof of identity. Never the last active Director; never Responsable when another holds it (the
-- role is unique); never a creditor. As a change of role by the Director (app.set_member_role): the cases held go back to
-- nobody, and every session of the account closes; the next sign-in carries the new role. Nobody else ever changes their own.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.change_own_role(wanted user_role) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  account record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.on_behalf_of() IS NOT NULL OR wanted NOT IN ('COLLECTION_MANAGER', 'CLAIMS_OFFICER', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT id, role, status INTO account FROM public.users WHERE id = me FOR UPDATE;
  IF NOT FOUND OR account.role <> 'DIRECTOR' OR account.status <> 'ACTIVE' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- The firm keeps a Director: the others are locked while this one leaves the role.
  PERFORM 1 FROM public.users WHERE role = 'DIRECTOR' AND status = 'ACTIVE' AND id <> me FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF wanted = 'COLLECTION_MANAGER' AND EXISTS (SELECT 1 FROM public.users WHERE role = 'COLLECTION_MANAGER' AND status <> 'DISABLED') THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.release_cases(me);
  UPDATE public.users SET role = wanted WHERE id = me;
  PERFORM app.close_account(me);
END
$$;
REVOKE ALL ON FUNCTION app.change_own_role(user_role) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.change_own_role(user_role) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
