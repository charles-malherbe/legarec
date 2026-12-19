-- « Faire en sorte que le développeur > directeur » (demande de l'utilisateur du 19/12/2026, option « Tous les droits ») :
-- the Developer has every right of the Director, in his own name and without any delegation, besides the technical
-- settings he already had. Every check of the database asks `app.staff_role()` who acts: it now answers DIRECTOR for a
-- Developer, so that each function and policy that lets a Director in lets him in too (team, delegations, firm settings
-- and signature, creditors and their bank accounts, billing, imports, reports, erasure of a debtor, every case read).
-- `app.real_role()` keeps the role of the account, for the few rules where they differ:
-- * a case: the Director acts on his own cases only; the Developer, who holds none, acts on those he treated until now
--   (held by nobody, by the manager or by an officer), never on a Director's, and now in his own name;
-- * the account itself (own role, two-factor authentication) reads the row of `users`, never this function.
-- The administrative delegation stays for the Collection manager, as before.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.real_role() RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT role FROM public.users WHERE id = app.user_id() AND status = 'ACTIVE' AND role <> 'CREDITOR'
$$;
REVOKE ALL ON FUNCTION app.real_role() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.real_role() TO legarec_staff, legarec_definer;

-- The Developer, in his own name, treats a case held by nobody, by the manager or by an officer: never a Director's.
-- Without an officer to check (NULL): whether he treats cases at all. His own: only the case he has just opened, before he
-- gives it up, as the Director does.
CREATE OR REPLACE FUNCTION app.reads_as_delegate(officer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.real_role() = 'DEVELOPER'
    AND (officer IS NULL OR officer = app.user_id() OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = officer AND u.role IN ('COLLECTION_MANAGER', 'CLAIMS_OFFICER'))), false)
$$;
-- Owned by legarec_definer (migration 20261125110000_foundation): the rights of the Director for the Developer.
CREATE OR REPLACE FUNCTION app.staff_role() RETURNS user_role LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE role WHEN 'DEVELOPER' THEN 'DIRECTOR'::public.user_role ELSE role END
  FROM public.users WHERE id = app.user_id() AND status = 'ACTIVE' AND role <> 'CREDITOR'
$$;


-- As before (migration 20261205210000_two_delegations), but the support of the Developer is still told to the Directors.
CREATE OR REPLACE FUNCTION app.support(target uuid, wanted support_action, keys text[]) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
  mine constant public.user_role := app.staff_role();
  touched boolean := true;
BEGIN
  -- Nothing is closed for good here: two people who support each other do not wait for each other.
  SELECT id, role, status INTO account FROM public.users WHERE id = target FOR NO KEY UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT (app.acts_as_director('TECHNICAL') OR app.administers_office()) OR account.status <> 'ACTIVE' OR account.id = app.user_id()
    OR (mine = 'DEVELOPER' AND account.role = 'CREDITOR')
    OR (mine = 'COLLECTION_MANAGER' AND account.role = 'DIRECTOR')
    -- Nobody imposes it on the Director.
    OR (wanted = 'SECOND_FACTOR_REQUIRED' AND account.role = 'DIRECTOR')
    -- That of the Developer: the Director alone. The others: the Developer; those of the creditors, who have none: the manager.
    OR (wanted = 'SECOND_FACTOR_RESET' AND mine <> 'DIRECTOR' AND (account.role = 'DEVELOPER' OR (mine = 'COLLECTION_MANAGER' AND account.role <> 'CREDITOR')))
  THEN
    PERFORM app.refuse('42501');
  END IF;
  CASE wanted
    WHEN 'SECOND_FACTOR_REQUIRED' THEN
      UPDATE public.users SET two_factor_required = true WHERE id = target AND NOT two_factor_required;
      touched := FOUND;
    WHEN 'SECOND_FACTOR_RESET' THEN
      DELETE FROM public.second_factors WHERE user_id = target;
      touched := FOUND;
      DELETE FROM public.backup_codes WHERE user_id = target;
      UPDATE public.user_sessions SET revoked_at = now() WHERE user_id = target AND revoked_at IS NULL;
      -- What was being set up goes with it: challenges of a key, step of an invitation.
      UPDATE public.auth_tokens SET used_at = now() WHERE user_id = target AND purpose <> 'RESET' AND used_at IS NULL;
    WHEN 'ACCOUNT_UNLOCKED' THEN
      touched := EXISTS (SELECT 1 FROM public.lockouts WHERE key_hash = ANY (app.digests(keys)) AND locked_until > now());
      DELETE FROM public.lockouts WHERE key_hash = ANY (app.digests(keys));
    ELSE
      NULL;
  END CASE;
  IF NOT touched THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- The Developer, who has the rights of the Director (19/12/2026), still tells the Directors what he does for an account.
  IF app.real_role() <> 'DIRECTOR' THEN
    PERFORM app.tell_director('SUPPORT_ACTION', app.user_id(), target, wanted);
  END IF;
END
$$;
-- As before (migration 20261206170000_invitation_hand_over), still told to the Directors when the Developer does it.
CREATE OR REPLACE FUNCTION app.hand_over_invitation(target uuid, digest bytea) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  drawn uuid;
  -- As long as the link of the e-mail.
  until constant timestamptz := now() + interval '72 hours';
BEGIN
  -- The same people as for cancelling it: the Director, or on their behalf the holder of the administrative delegation.
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM 1 FROM public.users WHERE id = target AND status = 'INVITED' AND id <> app.user_id()
    AND (role <> 'CREDITOR' OR (app.staff_role() = 'DEVELOPER') IS NOT TRUE) FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  -- Two links at the same time: the second one closes the first (as the worker does).
  PERFORM pg_advisory_xact_lock(hashtextextended('link:' || target::text, 0));
  INSERT INTO public.auth_tokens (purpose, user_id, token_hash, expires_at) VALUES ('INVITATION', target, digest, until) RETURNING id INTO drawn;
  UPDATE public.auth_tokens SET used_at = now() WHERE user_id = target AND purpose = 'INVITATION' AND used_at IS NULL AND id <> drawn;
  IF app.real_role() <> 'DIRECTOR' THEN
    PERFORM app.tell_director('SUPPORT_ACTION', app.user_id(), target, 'INVITATION_LINK');
  END IF;
  RETURN until;
END
$$;

-- As before (migration 20261209130000_delegation_rights), for the manager alone.
CREATE OR REPLACE FUNCTION app.set_delegation(wanted delegation_kind, holder user_role, active boolean) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  changed uuid;
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- The administrative delegation of the manager alone (19/12/2026): the Developer has the rights of the Director by his role.
  IF NOT (wanted = 'ADMINISTRATIVE' AND holder = 'COLLECTION_MANAGER') THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF active THEN
    INSERT INTO public.delegations (kind, delegate_role, granted_by) VALUES (wanted, holder, app.user_id())
    ON CONFLICT (kind, delegate_role) WHERE withdrawn_at IS NULL DO NOTHING RETURNING id INTO changed;
  ELSE
    UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = app.user_id()
    WHERE kind = wanted AND delegate_role = holder AND withdrawn_at IS NULL RETURNING id INTO changed;
  END IF;
  RETURN changed;
END
$$;

CREATE OR REPLACE FUNCTION app.open_delegations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE' AND u.id <> NEW.id) THEN
    UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = NEW.id WHERE withdrawn_at IS NULL AND granted_by <> NEW.id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.delegations) THEN
    INSERT INTO public.delegations (kind, delegate_role, granted_by)
    VALUES ('ADMINISTRATIVE', 'COLLECTION_MANAGER', NEW.id);
  END IF;
  RETURN NULL;
END
$$;

-- As before (migration 20261205100000_scheduled_reports): the Developer, who reads every case, may receive one too.
CREATE OR REPLACE FUNCTION app.queue_scheduled_reports(at timestamptz DEFAULT now()) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  local timestamp := at AT TIME ZONE 'Europe/Paris';
  today date := (at AT TIME ZONE 'Europe/Paris')::date;
  queued integer := 0;
  added integer;
  report record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF local::time < time '08:00' THEN
    RETURN 0;
  END IF;
  FOR report IN
    SELECT r.id, r.recipients FROM public.scheduled_reports r
    WHERE r.active AND r.last_run_on < today
      AND CASE r.frequency
        WHEN 'WEEKLY' THEN extract(isodow FROM today) = 1
        WHEN 'MONTHLY' THEN extract(day FROM today) = 1
        WHEN 'QUARTERLY' THEN extract(day FROM today) = 1 AND extract(month FROM today) IN (1, 4, 7, 10)
      END
    ORDER BY r.id FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.scheduled_reports SET last_run_on = today WHERE id = report.id;
    INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
    SELECT app.uuid_v7(), 'email', 'scheduled-report', jsonb_build_object('report', report.id, 'until', (today - 1)::text), 'STAFF', u.id
    FROM public.users u
    WHERE u.id = ANY (report.recipients) AND u.status = 'ACTIVE' AND u.role IN ('DIRECTOR', 'DEVELOPER', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
    GET DIAGNOSTICS added = ROW_COUNT;
    queued := queued + added;
  END LOOP;
  RETURN queued;
END
$$;

-- As before (migration 20261213235900_developer_as_manager), on the real role: never a call on a case of a Director for the Developer.
CREATE OR REPLACE FUNCTION app.take_incoming_call(answered boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  mine text;
  ringing uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR (app.real_role() = 'DEVELOPER' AND NOT app.reads_as_delegate(NULL)) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT u.extension INTO mine FROM public.users u WHERE u.id = app.user_id();
  IF mine IS NULL THEN
    RETURN false;
  END IF;
  SELECT l.id INTO ringing FROM public.calls l
  WHERE l.direction = 'INBOUND' AND l.extension = mine AND l.seen_at IS NULL AND l.started_at > now() - interval '2 minutes'
    AND (app.real_role() IS DISTINCT FROM 'DEVELOPER' OR EXISTS (SELECT 1 FROM public.cases c WHERE c.id = l.case_id AND app.reads_as_delegate(c.officer_id)))
  ORDER BY l.started_at DESC LIMIT 1 FOR UPDATE;
  IF ringing IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.calls SET seen_at = now(),
    answered_at = CASE WHEN answered THEN now() END,
    taken_by = CASE WHEN answered THEN app.user_id() END,
    on_behalf_of_id = CASE WHEN answered THEN app.on_behalf_of() END
  WHERE id = ringing;
  RETURN true;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Reads every case as the Director; acts as before on the cases he treated, never on a Director's.
CREATE OR REPLACE FUNCTION app.can_act_on_case(officer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(CASE (SELECT app.real_role())
    WHEN 'DEVELOPER' THEN app.reads_as_delegate(officer)
    WHEN 'DIRECTOR' THEN officer = app.user_id()
    ELSE app.can_read_case(officer)
  END, false)
$$;

-- The Developer needs no delegation any more: those still open end, withdrawn by whoever gave them.
UPDATE delegations SET withdrawn_at = now(), withdrawn_by = granted_by WHERE delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL;
