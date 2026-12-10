-- Removals asked on 10/12/2026 (lot/suppressions-equipe): an account of the team or of a creditor removed from Équipe, and
-- an OVH mailbox removed from Paramètres techniques › Boîtes e-mail (question 28 reversed by the user: « Suppression
-- confirmée »).
--
-- An account that never signed in and did nothing (no line of the journal as its author, no mailbox) is deleted for good;
-- one that acted is disabled, as « Désactiver » does, then anonymized: « Ancien collaborateur » (« Ancien interlocuteur »
-- for a creditor's), no address, no extension, no second factor, no session. What the append-only journals wrote of it
-- stays as written until their own purge, as with the anonymization of the accounts disabled for two years.
--
-- A mailbox is never removed while its holder is active or invited, never recouvrement@: the line goes « suppression en
-- cours » (its password erased at once), the worker removes it at OVH, then the line leaves the list and stays for the
-- history and the messages that went through it. Its address can then be given again.
--
-- What OVH refused is now kept by its reason (closed list), so that the screen says why and what to do.

-- ---------------------------------------------------------------- Mailboxes

ALTER TABLE mailboxes
  ADD COLUMN removing boolean NOT NULL DEFAULT false,
  ADD COLUMN removed_at timestamptz(3),
  ADD COLUMN ovh_error text,
  ADD CONSTRAINT mailboxes_removed CHECK (removed_at IS NULL OR (removing AND password_cipher IS NULL)),
  ADD CONSTRAINT mailboxes_ovh_error CHECK (ovh_error IS NULL OR ovh_error IN ('ADDRESS_EXISTS', 'REFUSED', 'RIGHTS', 'NOT_FOUND', 'TOO_MANY', 'UNREACHABLE'));
-- One live mailbox per address and per holder: a removed one leaves them free.
ALTER TABLE mailboxes DROP CONSTRAINT mailboxes_address_key;
CREATE UNIQUE INDEX mailboxes_address_live ON mailboxes (address) WHERE removed_at IS NULL;
DROP INDEX mailboxes_holder_once;
CREATE UNIQUE INDEX mailboxes_holder_once ON mailboxes (holder_id) WHERE holder_id IS NOT NULL AND removed_at IS NULL;

GRANT SELECT (removing, removed_at, ovh_error) ON mailboxes TO legarec_staff;
GRANT SELECT (removing, removed_at, ovh_error), UPDATE (removing, ovh_error, holder_id, kind) ON mailboxes TO legarec_definer;
GRANT SELECT (removing, removed_at, ovh_error), UPDATE (ovh_error) ON mailboxes TO legarec_worker;
GRANT UPDATE (removed_at) ON mailboxes TO legarec_definer;
GRANT DELETE ON mailbox_redirections, mailbox_auto_replies TO legarec_definer;

-- ---------------------------------------------------------------- Accounts

-- Deleted for good only once disabled, and only if it never signed in: the functions below decide the rest.
CREATE POLICY definer_erase ON users FOR DELETE TO legarec_definer USING (status = 'DISABLED' AND last_seen_at IS NULL);
GRANT SELECT (last_seen_at) ON users TO legarec_definer;
GRANT SELECT (actor_id) ON audit_log TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Never used: no sign-in, no line of the journal as its author, no mailbox (whose history keeps its holder).
CREATE FUNCTION app.account_unused(target uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((SELECT u.last_seen_at IS NULL FROM public.users u WHERE u.id = target), false)
    AND NOT EXISTS (SELECT 1 FROM public.audit_log a WHERE a.actor_id = target)
    AND NOT EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.holder_id = target)
$$;

-- The accounts « Supprimer » would delete for good, for whoever may remove them: the others are told nothing.
CREATE FUNCTION app.unused_members() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.id FROM public.users u
  WHERE app.administers_office() AND u.status IN ('ACTIVE', 'DISABLED') AND u.anonymized_at IS NULL AND app.account_unused(u.id)
$$;

-- « Supprimer » in Équipe: same rights as « Désactiver » (never a Director, never oneself, the accounts of the creditors
-- never by the Developer). `erase` is what the confirmation said: deleted for good, or disabled then anonymized; `expected`
-- the cases it gave back to the manager. Answers what was done: DELETED or ANONYMIZED.
CREATE FUNCTION app.remove_member(target uuid, expected integer, erase boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  PERFORM app.take_with_substituted(target);
  SELECT id, role, status, anonymized_at INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.status = 'INVITED' OR account.anonymized_at IS NOT NULL
    OR (app.staff_role() = 'DEVELOPER' AND account.role = 'CREDITOR') THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.administers_office() OR account.role = 'DIRECTOR' OR account.id = app.user_id() THEN
    PERFORM app.refuse('42501');
  END IF;
  -- What was confirmed is what is done.
  IF app.account_unused(target) <> erase OR app.release_cases(target) <> expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF account.status = 'ACTIVE' THEN
    UPDATE public.users SET status = 'DISABLED', disabled_at = now(), disabled_by = app.user_id() WHERE id = target;
  END IF;
  PERFORM app.close_account(target);
  DELETE FROM public.second_factors WHERE user_id = target;
  DELETE FROM public.backup_codes WHERE user_id = target;
  DELETE FROM public.auth_tokens WHERE user_id = target;
  DELETE FROM public.user_sessions WHERE user_id = target;
  DELETE FROM public.user_devices WHERE user_id = target;
  DELETE FROM public.notification_preferences WHERE user_id = target;
  DELETE FROM public.notifications WHERE user_id = target;
  DELETE FROM public.mailbox_requests WHERE user_id = target;
  IF erase THEN
    -- What was told to the Directors about it goes with it. Anything else that names it keeps it: anonymized then.
    BEGIN
      DELETE FROM public.notifications WHERE target_id = target AND actor_id IS DISTINCT FROM target;
      DELETE FROM public.users WHERE id = target;
      IF FOUND THEN
        RETURN 'DELETED';
      END IF;
    EXCEPTION WHEN foreign_key_violation THEN
      NULL;
    END;
  END IF;
  UPDATE public.users SET first_name = 'Ancien', last_name = CASE WHEN role = 'CREDITOR' THEN 'interlocuteur' ELSE 'collaborateur' END,
    email = id || '@anonyme.invalid', extension = NULL, password_hash = NULL, two_factor_required = (role = 'DEVELOPER'), disabled_reason = NULL,
    substitute_id = NULL, display = '{}', anonymized_at = now()
  WHERE id = target;
  RETURN 'ANONYMIZED';
END
$$;

-- As before (migration 20261205210000_two_delegations), and the mailbox of the address, if there is one already, is
-- the collaborator's: no request to create it a second time. Once it exists at OVH, they are invited at once.
CREATE OR REPLACE FUNCTION app.invite_member(wanted user_role, first text, last text, address citext, creditor uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  invited uuid;
  box record;
BEGIN
  -- Nobody but the Director names a Director; the accounts of the creditors are not the Developer's.
  IF NOT app.administers_office() OR (wanted = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR')
    OR (app.staff_role() = 'DEVELOPER' AND wanted = 'CREDITOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.users (role, first_name, last_name, email, creditor_id, invited_by, invited_at)
  VALUES (wanted, first, last, address, creditor, app.user_id(), now()) RETURNING id INTO invited;
  IF wanted = 'DEVELOPER' THEN
    PERFORM app.end_technical_delegation();
  END IF;
  IF wanted <> 'CREDITOR' THEN
    SELECT m.id, m.ovh_state, m.removing INTO box FROM public.mailboxes m
    WHERE m.address = invite_member.address AND m.removed_at IS NULL AND NOT m.protected AND m.holder_id IS NULL FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO public.mailbox_requests (user_id, local, requested_by) VALUES (invited, split_part(lower(address::text), '@', 1), app.user_id());
    ELSIF NOT box.removing THEN
      UPDATE public.mailboxes SET holder_id = invited, kind = 'MEMBER' WHERE id = box.id;
      IF box.ovh_state = 'DONE' THEN
        PERFORM app.enqueue('email', 'invitation', jsonb_build_object('userId', invited), 'mailbox-invitation:' || invited, NULL);
      END IF;
    END IF;
  END IF;
  RETURN invited;
END
$$;

-- ---------------------------------------------------------------- Mailboxes

-- « Supprimer la boîte »: the Director, or the Developer under the technical delegation; never recouvrement@, never the
-- mailbox of someone still active or invited. `typed` is the whole address typed in the confirmation.
CREATE FUNCTION app.remove_mailbox(target uuid, typed citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  box record;
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT m.id, m.address, m.protected, m.holder_id, m.removing INTO box FROM public.mailboxes m WHERE m.id = target AND m.removed_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF box.protected THEN
    PERFORM app.refuse('42501');
  END IF;
  IF box.address <> typed OR (box.removing AND (SELECT m.ovh_state FROM public.mailboxes m WHERE m.id = target) <> 'FAILED')
    OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = box.holder_id AND u.status <> 'DISABLED') THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.mailboxes SET removing = true, ovh_state = 'PENDING', ovh_error = NULL, password_cipher = NULL, password_changed_at = NULL WHERE id = target;
END
$$;

-- As before (migration 20261204130000_mailboxes), never on a mailbox being removed.
CREATE OR REPLACE FUNCTION app.renew_mailbox_password(target uuid, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailboxes SET password_cipher = cipher, password_changed_at = now(), ovh_state = 'PENDING', ovh_error = NULL
  WHERE id = target AND NOT protected AND NOT removing;
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
END
$$;

-- As before (migration 20261205230000_ovh_mailbox_census), with the live mailboxes only: one being removed waits for its
-- task, one removed is a new one if OVH still has it.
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
  PERFORM app.log('MAILBOX_FOUND', 'mailbox', added, '{}'::jsonb);
  RETURN true;
END
$$;

-- Removed at OVH (or already gone there): the line leaves the list, its redirections and its reply with it.
CREATE FUNCTION app.mailbox_removed(removed_box uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailboxes SET removed_at = now(), ovh_state = 'DONE', ovh_error = NULL
  WHERE id = removed_box AND removing AND removed_at IS NULL AND NOT protected;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  DELETE FROM public.mailbox_redirections WHERE mailbox_id = removed_box;
  DELETE FROM public.mailbox_auto_replies WHERE mailbox_id = removed_box;
  PERFORM app.log('MAILBOX_REMOVED', 'mailbox', removed_box, '{}'::jsonb);
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION app.account_unused(uuid), app.unused_members(), app.remove_member(uuid, integer, boolean), app.remove_mailbox(uuid, citext),
  app.mailbox_removed(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unused_members(), app.remove_member(uuid, integer, boolean), app.remove_mailbox(uuid, citext) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.mailbox_removed(uuid) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
