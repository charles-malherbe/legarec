-- The administrative delegation without any case (OFFICE), held by the Developer (request of 03/12/2026). It covers what
-- reads no case, no creditor and no money: the accounts of the team, the settings of the firm (its identity stays the
-- Director's), the validation of the templates and the interest rates. Everything else keeps asking for ADMINISTRATIVE,
-- which only the manager may hold. « Le Développeur ne lit aucun dossier » stays true: the reading of the cases goes by
-- role, never by delegation.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.has_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(
    app.staff_role() = (CASE wanted::text WHEN 'TECHNICAL' THEN 'DEVELOPER' WHEN 'OFFICE' THEN 'DEVELOPER' WHEN 'ADMINISTRATIVE' THEN 'COLLECTION_MANAGER' END)::public.user_role
    -- Given by the Director in office: the delegations of a former one stop with them.
    AND EXISTS (SELECT 1 FROM public.delegations WHERE kind = wanted AND withdrawn_at IS NULL AND granted_by = app.director_id()), false)
$$;
-- The Director, or a delegate acting on their behalf who holds one of these delegations. The Developer holds two of them
-- and acts once for a request: either one opens what the other one does not.
CREATE OR REPLACE FUNCTION app.acts_as_director(VARIADIC kinds delegation_kind[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  -- Withdrawn meanwhile, the delegation it acts with stops the action, as before.
  SELECT coalesce(app.staff_role() = 'DIRECTOR' OR (
    app.setting('acting_for') IS NOT NULL AND app.on_behalf_of() IS NOT NULL
    AND EXISTS (SELECT 1 FROM unnest(kinds) AS k (kind) WHERE app.has_delegation(k.kind))), false)
$$;
-- The delegations of the Developer end when another one takes the place: the new person is given them again by the Director.
CREATE OR REPLACE FUNCTION app.end_technical_delegation() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() = 'DIRECTOR' THEN
    RETURN;
  END IF;
  UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = app.user_id() WHERE kind::text IN ('TECHNICAL', 'OFFICE') AND withdrawn_at IS NULL;
  PERFORM app.tell_director((CASE WHEN FOUND THEN 'DELEGATION_ENDED' ELSE 'DEVELOPER_CHANGED' END)::public.notification_kind, app.user_id(), app.user_id());
END
$$;
CREATE OR REPLACE FUNCTION app.resume_session(wanted account_portal, hashes text[], background boolean)
RETURNS TABLE (session_id uuid, user_id uuid, role user_role, creditor_id uuid, complete boolean, proved_at timestamptz, second_factor boolean, delegations text[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known record;
BEGIN
  SELECT s.id, s.user_id, u.role, u.creditor_id, (NOT s.second_factor_needed OR s.second_factor_at IS NOT NULL) AS complete, s.proved_at, s.last_seen_at INTO known
  FROM public.user_sessions s JOIN public.users u ON u.id = s.user_id LEFT JOIN public.creditors c ON c.id = u.creditor_id
  WHERE s.token_hash = ANY (app.digests(hashes)) AND s.portal = wanted AND s.revoked_at IS NULL AND s.expires_at > now() AND s.last_seen_at > now() - interval '30 minutes'
    AND u.status = 'ACTIVE' AND (wanted = 'STAFF') = (u.role <> 'CREDITOR') AND (u.role <> 'CREDITOR' OR c.portal_enabled);
  IF NOT FOUND THEN
    RETURN;
  END IF;
  -- Once a minute is enough. The account, then its sessions: the same order as whatever closes them.
  IF known.complete AND NOT background AND known.last_seen_at < now() - interval '1 minute' THEN
    UPDATE public.users u SET last_seen_at = now() WHERE u.id = known.user_id AND u.status = 'ACTIVE' AND u.role = known.role;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    UPDATE public.user_sessions s SET last_seen_at = now() WHERE s.id = known.id AND s.revoked_at IS NULL;
    IF NOT FOUND THEN
      RETURN;
    END IF;
  END IF;
  RETURN QUERY SELECT known.id, known.user_id, known.role, known.creditor_id, known.complete, known.proved_at,
    EXISTS (SELECT 1 FROM public.second_factors f WHERE f.user_id = known.user_id AND f.confirmed_at IS NOT NULL), ARRAY(
    SELECT d.kind::text FROM public.delegations d
    WHERE d.withdrawn_at IS NULL AND d.granted_by = app.director_id()
      AND known.role = (CASE d.kind WHEN 'TECHNICAL' THEN 'DEVELOPER' WHEN 'OFFICE' THEN 'DEVELOPER' WHEN 'ADMINISTRATIVE' THEN 'COLLECTION_MANAGER' END)::public.user_role
    ORDER BY 1);
END
$$;

-- The accounts of the team: with OFFICE, never those of the creditors, which belong to a creditor.
CREATE OR REPLACE FUNCTION app.invite_member(wanted user_role, first text, last text, address citext, creditor uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  invited uuid;
BEGIN
  -- Nobody but the Director names a Director; the accounts of the creditors are not the Developer's.
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') OR (wanted = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR')
    OR (app.staff_role() = 'DEVELOPER' AND wanted = 'CREDITOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.users (role, first_name, last_name, email, creditor_id, invited_by, invited_at)
  VALUES (wanted, first, last, address, creditor, app.user_id(), now()) RETURNING id INTO invited;
  IF wanted = 'DEVELOPER' THEN
    PERFORM app.end_technical_delegation();
  END IF;
  IF wanted <> 'CREDITOR' THEN
    INSERT INTO public.mailbox_requests (user_id, local, requested_by) VALUES (invited, split_part(lower(address::text), '@', 1), app.user_id());
  END IF;
  RETURN invited;
END
$$;
CREATE OR REPLACE FUNCTION app.cancel_invitation(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM 1 FROM public.users WHERE id = target AND status = 'INVITED' AND (role <> 'CREDITOR' OR (app.staff_role() = 'DEVELOPER') IS NOT TRUE) FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  DELETE FROM public.auth_tokens WHERE user_id = target;
  DELETE FROM public.mailbox_requests WHERE user_id = target;
  DELETE FROM public.users WHERE id = target;
END
$$;
CREATE OR REPLACE FUNCTION app.disable_member(target uuid, reason text, expected integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  PERFORM app.take_with_substituted(target);
  SELECT id, role, status INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.status <> 'ACTIVE' THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') OR account.role = 'DIRECTOR' OR account.id = app.user_id() OR (app.staff_role() = 'DEVELOPER' AND account.role = 'CREDITOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  -- What was confirmed is what is done.
  IF app.release_cases(target) <> expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.users SET status = 'DISABLED', disabled_at = now(), disabled_by = app.user_id(), disabled_reason = reason WHERE id = target;
  PERFORM app.close_account(target);
END
$$;
CREATE OR REPLACE FUNCTION app.enable_member(target uuid) RETURNS user_status
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
  opened public.user_status;
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT id, role, status, password_hash IS NOT NULL AS activated, anonymized_at INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.status <> 'DISABLED' OR account.anonymized_at IS NOT NULL OR (app.staff_role() = 'DEVELOPER' AND account.role = 'CREDITOR') THEN
    PERFORM app.refuse('LG404');
  END IF;
  opened := CASE WHEN account.activated THEN 'ACTIVE' ELSE 'INVITED' END;
  UPDATE public.users SET status = opened, disabled_at = NULL, disabled_by = NULL, disabled_reason = NULL,
    invited_at = CASE opened WHEN 'INVITED' THEN now() ELSE invited_at END WHERE id = target;
  IF account.role = 'DEVELOPER' THEN
    PERFORM app.end_technical_delegation();
  END IF;
  RETURN opened;
END
$$;
CREATE OR REPLACE FUNCTION app.set_member_role(target uuid, wanted user_role) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  PERFORM app.take_with_substituted(target);
  SELECT id, role, status INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  -- A creditor account never becomes a staff account, and nobody changes their own role.
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') OR account.role IN ('DIRECTOR', 'CREDITOR') OR wanted = 'CREDITOR' OR account.id = app.user_id() OR account.status <> 'ACTIVE'
    -- Nobody but the Director names a Director.
    OR (wanted = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF account.role = wanted THEN
    RETURN;
  END IF;
  -- Giving away the cases is not the Developer's: someone who holds some is left to the Director and the manager.
  IF app.staff_role() = 'DEVELOPER' AND EXISTS (SELECT 1 FROM public.cases WHERE officer_id = target) THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.release_cases(target);
  UPDATE public.users SET role = wanted WHERE id = target;
  IF wanted = 'DEVELOPER' THEN
    PERFORM app.end_technical_delegation();
  END IF;
  PERFORM app.close_account(target);
END
$$;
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
  IF NOT app.acts_as_director('TECHNICAL', 'ADMINISTRATIVE', 'OFFICE') OR account.status <> 'ACTIVE' OR account.id = app.user_id()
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
  IF mine <> 'DIRECTOR' THEN
    PERFORM app.tell_director('SUPPORT_ACTION', app.user_id(), target, wanted);
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION app.review_template(code text, approved boolean, why text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  pending uuid;
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('template:' || code, 0));
  SELECT v.id INTO pending FROM public.template_versions v WHERE v.template_code = code AND v.state = 'WAITING' FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF approved THEN
    UPDATE public.template_versions v SET state = 'ARCHIVED', updated_at = now() WHERE v.template_code = code AND v.state = 'PUBLISHED';
    UPDATE public.template_versions v SET state = 'PUBLISHED', published_at = now(), reviewed_by = app.user_id(), on_behalf_of_id = app.on_behalf_of(),
      review_reason = nullif(btrim(why), ''), updated_at = now(),
      number = coalesce((SELECT max(n.number) FROM public.template_versions n WHERE n.template_code = code), 1) + 1
    WHERE v.id = pending;
  ELSE
    UPDATE public.template_versions v SET state = 'REJECTED', reviewed_by = app.user_id(), on_behalf_of_id = app.on_behalf_of(), review_reason = nullif(btrim(why), ''), updated_at = now()
    WHERE v.id = pending;
  END IF;
  PERFORM app.log(CASE WHEN approved THEN 'TEMPLATE_PUBLISHED' ELSE 'TEMPLATE_REJECTED' END, 'template_version', pending, '{}');
END
$$;
CREATE OR REPLACE FUNCTION app.save_interest_rate(wanted interest_rate_kind, semester date, bp integer, expected integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rate:' || wanted::text || semester::text, 0));
  IF (SELECT r.rate_bp FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester) IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.interest_rates AS r (kind, valid_from, rate_bp, entered_by, on_behalf_of_id)
  VALUES (wanted, semester, bp, app.user_id(), app.on_behalf_of())
  ON CONFLICT (kind, valid_from) DO UPDATE SET rate_bp = EXCLUDED.rate_bp, entered_by = EXCLUDED.entered_by, on_behalf_of_id = EXCLUDED.on_behalf_of_id, updated_at = now();
END
$$;
CREATE OR REPLACE FUNCTION app.save_setting(wanted text, new_value jsonb, version_id uuid, previous bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT (CASE
    WHEN wanted IN ('firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.holder', 'firm.cabinet.bankName',
      'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress') THEN coalesce(app.staff_role() = 'DIRECTOR', false)
    WHEN wanted LIKE 'firm.%' THEN app.acts_as_director('ADMINISTRATIVE', 'OFFICE')
    WHEN wanted LIKE 'technical.%' THEN app.acts_as_director('TECHNICAL')
    ELSE false
  END) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.settings AS s (key, value, updated_by, on_behalf_of_id) VALUES (wanted, new_value, app.user_id(), app.on_behalf_of())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = s.version + 1, updated_by = EXCLUDED.updated_by, on_behalf_of_id = EXCLUDED.on_behalf_of_id, updated_at = now();
  INSERT INTO public.setting_versions (id, key, previous_cipher, changed_by, on_behalf_of_id) VALUES (version_id, wanted, previous, app.user_id(), app.on_behalf_of());
END
$$;

-- Removed as they are saved (migration 20261203000000_interest_rate_removal).
CREATE OR REPLACE FUNCTION app.remove_interest_rate(wanted interest_rate_kind, semester date, expected integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE', 'OFFICE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rate:' || wanted::text || semester::text, 0));
  IF (SELECT r.rate_bp FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester) IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  DELETE FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester;
END
$$;

-- The Developer holds it from now on, given by the Director in office (request of 03/12/2026); the Director withdraws it in
-- Mon compte › Délégations.
INSERT INTO delegations (kind, granted_by)
SELECT 'OFFICE', app.director_id() WHERE app.director_id() IS NOT NULL AND NOT EXISTS (SELECT 1 FROM delegations WHERE kind = 'OFFICE' AND withdrawn_at IS NULL);

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
