-- The requests of a mailbox made at the invitation of a collaborator (reported by the user on 11/12/2026). When the
-- mailbox was already at OVH, the reading of the night took it in and gave it to the collaborator, but left their request
-- open: « Créer la boîte » could only be refused (the address exists), and the request stayed in the list. Now a mailbox
-- found at OVH, or already here, closes the open request of its holder; the requests left open that way are closed below.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- The request of the holder of a live mailbox at this address is done: no one decided it, the mailbox was there.
CREATE FUNCTION app.close_found_requests(wanted citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.mailbox_requests r SET status = 'DONE', decided_at = now()
  WHERE r.status = 'OPEN' AND (r.local || '@legarec.fr')::citext = wanted
    AND EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.address = wanted AND m.removed_at IS NULL AND m.holder_id = r.user_id);
END
$$;
REVOKE ALL ON FUNCTION app.close_found_requests(citext) FROM PUBLIC;

-- As before (migration 20261209190000_removals), closing the request of the holder of the mailbox found.
CREATE OR REPLACE FUNCTION app.record_ovh_mailbox(local text, size integer, used integer) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  wanted constant citext := (local || '@legarec.fr')::citext;
  current record;
  holder uuid;
  added uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF size IS NULL OR used IS NULL OR size <= 0 OR size > 1000000 OR used < 0 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT m.id, m.ovh_state, m.removing INTO current FROM public.mailboxes m WHERE m.address = wanted AND m.removed_at IS NULL FOR UPDATE;
  IF FOUND THEN
    -- Being made, or removed, at OVH: its own task says what OVH did.
    IF current.ovh_state = 'PENDING' OR current.removing THEN
      RETURN false;
    END IF;
    UPDATE public.mailboxes SET size_mb = size, used_mb = least(used, 1000000) WHERE id = current.id;
    IF current.ovh_state = 'FAILED' THEN
      UPDATE public.mailboxes SET ovh_state = 'DONE', ovh_error = NULL, password_cipher = NULL, password_changed_at = NULL
      WHERE id = current.id AND NOT protected;
    END IF;
    PERFORM app.close_found_requests(wanted);
    RETURN false;
  END IF;
  SELECT u.id INTO holder FROM public.users u
  WHERE u.email = wanted AND u.role <> 'CREDITOR' AND u.status IN ('ACTIVE', 'INVITED')
    AND NOT EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.holder_id = u.id AND m.removed_at IS NULL);
  INSERT INTO public.mailboxes (address, kind, holder_id, size_mb, used_mb, ovh_state)
  VALUES (wanted, CASE WHEN holder IS NULL THEN 'FUNCTION' ELSE 'MEMBER' END::mailbox_kind, holder, size, least(used, 1000000), 'DONE')
  ON CONFLICT DO NOTHING
  RETURNING id INTO added;
  IF added IS NULL THEN
    RETURN false;
  END IF;
  PERFORM app.close_found_requests(wanted);
  PERFORM app.log('MAILBOX_FOUND', 'mailbox', added, '{}'::jsonb);
  RETURN true;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The requests already left open: a live mailbox at their address without a holder goes to the collaborator who asked
-- for it (still active or invited, with no other mailbox), as the invitation would have done; then every request whose
-- mailbox is theirs is done.
UPDATE mailboxes m SET holder_id = r.user_id, kind = 'MEMBER'
FROM mailbox_requests r JOIN users u ON u.id = r.user_id
WHERE r.status = 'OPEN' AND m.address = (r.local || '@legarec.fr')::citext AND m.removed_at IS NULL AND m.holder_id IS NULL
  AND NOT m.protected AND NOT m.removing AND u.status IN ('ACTIVE', 'INVITED') AND u.role <> 'CREDITOR' AND u.email = m.address
  AND NOT EXISTS (SELECT 1 FROM mailboxes o WHERE o.holder_id = u.id AND o.removed_at IS NULL);
UPDATE mailbox_requests r SET status = 'DONE', decided_at = now()
WHERE r.status = 'OPEN' AND EXISTS (
  SELECT 1 FROM mailboxes m WHERE m.address = (r.local || '@legarec.fr')::citext AND m.removed_at IS NULL AND m.holder_id = r.user_id);
