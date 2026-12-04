-- Two kinds of delegations of the Director from now on (request of 04/12/2026): technical, and administrative. The
-- Developer may hold both, the manager the administrative one. OFFICE (« administrative, sans dossiers », 03/12/2026)
-- becomes the administrative delegation of the Developer: a delegation now names the role it is given to.
--
-- « Développeur : aucun dossier » stays true. The administrative delegation of the Developer opens exactly what OFFICE
-- opened (the team, the settings of the firm, the validation of the templates, the interest rates): never a case, a
-- creditor, the billing or the GDPR. So app.has_delegation and app.acts_as_director keep meaning the whole delegation,
-- which for ADMINISTRATIVE only the manager holds; app.administers_office says who may act on what reads no case.
--
-- An enum value cannot be dropped, so delegation_kind is rebuilt, with what carries it: the columns kind and acting_for,
-- the three functions that take a kind and the five policies that name one.

ALTER TABLE delegations NO FORCE ROW LEVEL SECURITY;
ALTER TABLE outbox NO FORCE ROW LEVEL SECURITY;
ALTER TABLE delegations ADD COLUMN delegate_role user_role;
UPDATE delegations SET delegate_role = (CASE kind WHEN 'ADMINISTRATIVE' THEN 'COLLECTION_MANAGER' ELSE 'DEVELOPER' END)::user_role;
-- History included: the OFFICE given and withdrawn are the administrative delegation of the Developer.
UPDATE delegations SET kind = 'ADMINISTRATIVE' WHERE kind = 'OFFICE';
UPDATE outbox SET acting_for = 'ADMINISTRATIVE' WHERE acting_for = 'OFFICE';
ALTER TABLE delegations ALTER COLUMN delegate_role SET NOT NULL;
ALTER TABLE delegations FORCE ROW LEVEL SECURITY;
ALTER TABLE outbox FORCE ROW LEVEL SECURITY;

DROP POLICY staff_read ON creditor_bank_accounts;
DROP POLICY staff_change ON creditor_bank_accounts;
DROP POLICY staff_add ON creditor_bank_accounts;
DROP POLICY staff_own ON billing_pdfs;
DROP POLICY staff_own ON statement_pdfs;
DROP FUNCTION app.set_delegation(delegation_kind, boolean);
DROP FUNCTION app.acts_as_director(delegation_kind[]);
DROP FUNCTION app.has_delegation(delegation_kind);

DROP INDEX delegations_open;
ALTER TYPE delegation_kind RENAME TO delegation_kind_old;
CREATE TYPE delegation_kind AS ENUM ('TECHNICAL', 'ADMINISTRATIVE');
ALTER TABLE delegations ALTER COLUMN kind TYPE delegation_kind USING kind::text::delegation_kind;
ALTER TABLE outbox ALTER COLUMN acting_for TYPE delegation_kind USING acting_for::text::delegation_kind;
DROP TYPE delegation_kind_old;

-- One open delegation at most per kind and per role; technical to the Developer, administrative to the Developer or the manager.
CREATE UNIQUE INDEX delegations_open ON delegations (kind, delegate_role) WHERE withdrawn_at IS NULL;
ALTER TABLE delegations ADD CONSTRAINT delegations_delegate CHECK (
  (kind = 'TECHNICAL' AND delegate_role = 'DEVELOPER') OR (kind = 'ADMINISTRATIVE' AND delegate_role IN ('DEVELOPER', 'COLLECTION_MANAGER')));
GRANT SELECT (delegate_role) ON delegations TO legarec_staff, legarec_worker;
GRANT INSERT (delegate_role) ON delegations TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The person calling holds this delegation, given to their role by the Director in office: the delegations of a former
-- one stop with them.
CREATE FUNCTION app.holds_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM public.delegations
    WHERE kind = wanted AND delegate_role = app.staff_role() AND withdrawn_at IS NULL AND granted_by = app.director_id()), false)
$$;
-- The whole delegation: the administrative one of the Developer stops at what reads no case (app.administers_office).
CREATE FUNCTION app.has_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.holds_delegation(wanted) AND (wanted = 'TECHNICAL' OR app.staff_role() = 'COLLECTION_MANAGER'), false)
$$;
-- The Director, or a delegate acting on their behalf who holds one of these delegations whole. Withdrawn meanwhile, the
-- delegation it acts with stops the action, as before.
CREATE FUNCTION app.acts_as_director(VARIADIC kinds delegation_kind[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.staff_role() = 'DIRECTOR' OR (
    app.setting('acting_for') IS NOT NULL AND app.on_behalf_of() IS NOT NULL
    AND EXISTS (SELECT 1 FROM unnest(kinds) AS k (kind) WHERE app.has_delegation(k.kind))), false)
$$;
-- What reads no case, no creditor and no money: the accounts of the team, the settings of the firm (its identity stays the
-- Director's), the validation of the templates and the interest rates. The Director, or the holder of the administrative
-- delegation, the Developer as the manager, acting on their behalf.
CREATE FUNCTION app.administers_office() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.staff_role() = 'DIRECTOR' OR (
    app.setting('acting_for') IS NOT NULL AND app.on_behalf_of() IS NOT NULL AND app.holds_delegation('ADMINISTRATIVE')), false)
$$;
-- As before (migration 20261125110000_foundation): the delegation acted with must still be held, whole or not.
CREATE OR REPLACE FUNCTION app.on_behalf_of() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.setting('acting_for') IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT app.holds_delegation(app.setting('acting_for')::public.delegation_kind) THEN
    RAISE EXCEPTION 'delegation withdrawn' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN app.director_id();
END
$$;
DO $$
DECLARE
  everyone constant text := 'legarec_auth, legarec_staff, legarec_partner, legarec_debtor, legarec_hook, legarec_service, legarec_worker, legarec_retention';
BEGIN
  EXECUTE 'GRANT EXECUTE ON FUNCTION app.holds_delegation(delegation_kind), app.has_delegation(delegation_kind) TO ' || everyone;
END
$$;
REVOKE EXECUTE ON FUNCTION app.acts_as_director(delegation_kind[]), app.administers_office() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.acts_as_director(delegation_kind[]), app.administers_office() TO legarec_staff;
REVOKE EXECUTE ON FUNCTION app.holds_delegation(delegation_kind), app.has_delegation(delegation_kind) FROM PUBLIC;

-- The Director alone gives or withdraws a delegation, to the role it names: a delegate can neither keep nor take one back.
CREATE FUNCTION app.set_delegation(wanted delegation_kind, holder user_role, active boolean) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  changed uuid;
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT ((wanted = 'TECHNICAL' AND holder = 'DEVELOPER') OR (wanted = 'ADMINISTRATIVE' AND holder IN ('DEVELOPER', 'COLLECTION_MANAGER'))) THEN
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
REVOKE EXECUTE ON FUNCTION app.set_delegation(delegation_kind, user_role, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.set_delegation(delegation_kind, user_role, boolean) TO legarec_staff;

-- The first Director gives all of them, as before (migration 20261125150000_accounts).
CREATE OR REPLACE FUNCTION app.open_delegations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = NEW.id WHERE withdrawn_at IS NULL AND granted_by <> NEW.id;
  IF NOT EXISTS (SELECT 1 FROM public.delegations) THEN
    INSERT INTO public.delegations (kind, delegate_role, granted_by)
    VALUES ('TECHNICAL', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'COLLECTION_MANAGER', NEW.id);
  END IF;
  RETURN NULL;
END
$$;

-- The delegations of the Developer end when another one takes the place: the new person is given them again by the Director.
CREATE OR REPLACE FUNCTION app.end_technical_delegation() RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() = 'DIRECTOR' THEN
    RETURN;
  END IF;
  UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = app.user_id() WHERE delegate_role = 'DEVELOPER' AND withdrawn_at IS NULL;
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
    WHERE d.withdrawn_at IS NULL AND d.granted_by = app.director_id() AND d.delegate_role = known.role
    ORDER BY 1);
END
$$;

-- As before (migration 20261203070000_member_changes), with app.administers_office.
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
  DELETE FROM public.auth_tokens WHERE user_id = target;
  DELETE FROM public.mailbox_requests WHERE user_id = target;
  DELETE FROM public.users WHERE id = target;
END
$$;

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
    OR (account.role = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR')
    OR (account.role = 'CREDITOR' AND app.staff_role() = 'DEVELOPER')
    OR (account.role <> 'CREDITOR' AND address <> account.email) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users SET first_name = first, last_name = last, email = address WHERE id = target;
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
  IF NOT app.administers_office() OR account.role = 'DIRECTOR' OR account.id = app.user_id() OR (app.staff_role() = 'DEVELOPER' AND account.role = 'CREDITOR') THEN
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
  IF NOT app.administers_office() THEN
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

CREATE OR REPLACE FUNCTION app.invite_member(wanted user_role, first text, last text, address citext, creditor uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  invited uuid;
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
    INSERT INTO public.mailbox_requests (user_id, local, requested_by) VALUES (invited, split_part(lower(address::text), '@', 1), app.user_id());
  END IF;
  RETURN invited;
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
  IF NOT app.administers_office() OR account.role IN ('DIRECTOR', 'CREDITOR') OR wanted = 'CREDITOR' OR account.id = app.user_id() OR account.status <> 'ACTIVE'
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
  IF NOT app.administers_office() THEN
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
  IF NOT app.administers_office() THEN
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

CREATE OR REPLACE FUNCTION app.remove_interest_rate(wanted interest_rate_kind, semester date, expected integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rate:' || wanted::text || semester::text, 0));
  IF (SELECT r.rate_bp FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester) IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  DELETE FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester;
END
$$;

CREATE OR REPLACE FUNCTION app.save_setting(wanted text, new_value jsonb, version_id uuid, previous bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT (CASE
    WHEN wanted IN ('firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.holder', 'firm.cabinet.bankName',
      'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress') THEN coalesce(app.staff_role() = 'DIRECTOR', false)
    WHEN wanted LIKE 'firm.%' THEN app.administers_office()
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

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- As they were last written: the whole administrative delegation, the manager's.
CREATE POLICY staff_read ON creditor_bank_accounts FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) = 'DIRECTOR' OR (SELECT app.has_delegation('ADMINISTRATIVE')));
CREATE POLICY staff_change ON creditor_bank_accounts FOR UPDATE TO legarec_staff USING ((SELECT app.acts_as_director('ADMINISTRATIVE'))) WITH CHECK ((SELECT app.acts_as_director('ADMINISTRATIVE')));
CREATE POLICY staff_add ON creditor_bank_accounts FOR INSERT TO legarec_staff WITH CHECK (
  (SELECT app.acts_as_director('ADMINISTRATIVE')) AND created_by = (SELECT app.user_id()) AND confirmed_by IS NULL
  AND NOT (on_behalf_of_id IS DISTINCT FROM (SELECT app.on_behalf_of())));
CREATE POLICY staff_own ON billing_pdfs FOR ALL TO legarec_staff USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.acts_as_director('ADMINISTRATIVE') AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
CREATE POLICY staff_own ON statement_pdfs FOR ALL TO legarec_staff USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.acts_as_director('ADMINISTRATIVE') AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
