-- The mailboxes of legarec.fr as OVH has them, read every night by the worker (`mailbox-census`, question 239): the size
-- and the space used of each, and the mailboxes made before the application, or outside it, written here with no password
-- known (« Mot de passe à mettre à jour »). A mailbox whose creation or password failed, and that OVH has, exists there:
-- its password is not known either. Nothing is ever deleted here, even a mailbox OVH no longer lists.

GRANT INSERT (used_mb, ovh_state), UPDATE (size_mb, used_mb) ON mailboxes TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- True when the mailbox was not known here. A collaborator whose account has this address, and no mailbox yet, holds it.
CREATE FUNCTION app.record_ovh_mailbox(local text, size integer, used integer) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  wanted constant citext := (local || '@legarec.fr')::citext;
  current public.mailboxes.ovh_state%TYPE;
  holder uuid;
  added uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF size IS NULL OR used IS NULL OR size <= 0 OR size > 1000000 OR used < 0 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT m.ovh_state INTO current FROM public.mailboxes m WHERE m.address = wanted FOR UPDATE;
  IF FOUND THEN
    -- Being made at OVH: its own task says what OVH did.
    IF current = 'PENDING' THEN
      RETURN false;
    END IF;
    UPDATE public.mailboxes SET size_mb = size, used_mb = least(used, 1000000) WHERE address = wanted;
    IF current = 'FAILED' THEN
      UPDATE public.mailboxes SET ovh_state = 'DONE', password_cipher = NULL, password_changed_at = NULL
      WHERE address = wanted AND NOT protected;
    END IF;
    RETURN false;
  END IF;
  SELECT u.id INTO holder FROM public.users u
  WHERE u.email = wanted AND u.role <> 'CREDITOR' AND u.status IN ('ACTIVE', 'INVITED')
    AND NOT EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.holder_id = u.id);
  INSERT INTO public.mailboxes (address, kind, holder_id, size_mb, used_mb, ovh_state)
  VALUES (wanted, CASE WHEN holder IS NULL THEN 'FUNCTION' ELSE 'MEMBER' END::mailbox_kind, holder, size, least(used, 1000000), 'DONE')
  ON CONFLICT DO NOTHING
  RETURNING id INTO added;
  IF added IS NULL THEN
    RETURN false;
  END IF;
  PERFORM app.log('MAILBOX_FOUND', 'mailbox', added, '{}'::jsonb);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app.record_ovh_mailbox(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.record_ovh_mailbox(text, integer, integer) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
