-- The cancellation of an invitation failed (reported by the user on 11/12/2026: « L’action n’a pas abouti »). Since
-- migration 20261211110000_mailbox_requests_found, a mailbox found at OVH goes to the collaborator invited at its address,
-- and a link handed over in person is told to the Directors about the person invited: both name the account, which could
-- then no longer be deleted. The mailbox stays, given back to the firm (as a mailbox of a function, removed from the
-- list if wanted); what was told to the Directors about the person goes with the invitation, as with « Supprimer ».

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.cancel_invitation(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM 1 FROM public.users WHERE id = target AND status = 'INVITED' AND (role <> 'CREDITOR' OR (app.staff_role() = 'DEVELOPER') IS NOT TRUE) FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  UPDATE public.mailboxes SET holder_id = NULL, kind = 'FUNCTION' WHERE holder_id = target;
  DELETE FROM public.notifications WHERE target_id = target;
  DELETE FROM public.auth_tokens WHERE user_id = target;
  DELETE FROM public.mailbox_requests WHERE user_id = target;
  DELETE FROM public.users WHERE id = target;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
