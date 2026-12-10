-- Three answers of the user (07/12/2026, DECISIONS.md):
-- * question 379: a delegation holds while a Director is in office, not only the one who gave it. It falls when none is
--   left, and a Director who then takes office gives it again. It is still acted on behalf of the Director who gave it.
-- * question 275: the administrative delegation of the Developer opens what that of the manager opens (creditors, billing,
--   remittances, credit notes, the registry of the RGPD, the assignment of cases), and, while acting with it, the reading
--   of the cases of the manager's scope: never a case of a Director, never an action on a case (choice of 07/12/2026,
--   question 410). Without it, the Developer still reads no case. The bank accounts of the creditors (where the money goes)
--   stay the Director's and the manager's: neither typed, confirmed nor shown by the Developer (same choice).
-- * question 248: the erasure asked by a debtor, by the Director alone.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Given to the role of the caller and not withdrawn, while a Director is in office (question 379).
CREATE OR REPLACE FUNCTION app.holds_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM public.delegations WHERE kind = wanted AND delegate_role = app.staff_role() AND withdrawn_at IS NULL)
    AND EXISTS (SELECT 1 FROM public.users WHERE role = 'DIRECTOR' AND status = 'ACTIVE'), false)
$$;

-- The whole delegation: the administrative one of the Developer is now that of the manager (question 275).
CREATE OR REPLACE FUNCTION app.has_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app.holds_delegation(wanted)
$$;

-- On behalf of the Director who gave the delegation acted with, even when they have left since, while another one is in office.
CREATE OR REPLACE FUNCTION app.on_behalf_of() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  giver uuid;
BEGIN
  IF app.setting('acting_for') IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT d.granted_by INTO giver FROM public.delegations d
  WHERE d.kind = app.setting('acting_for')::public.delegation_kind AND d.delegate_role = app.staff_role() AND d.withdrawn_at IS NULL;
  IF giver IS NULL OR NOT app.holds_delegation(app.setting('acting_for')::public.delegation_kind) THEN
    RAISE EXCEPTION 'delegation withdrawn' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN giver;
END
$$;

-- The Developer, acting with the administrative delegation, reads a case held by nobody, by the manager or by an officer:
-- never one of a Director. Without an officer to check (NULL), whether they read for the Director at all: the creditors.
CREATE FUNCTION app.reads_as_delegate(officer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.staff_role() = 'DEVELOPER' AND app.setting('acting_for') = 'ADMINISTRATIVE' AND app.holds_delegation('ADMINISTRATIVE')
    AND (officer IS NULL OR EXISTS (SELECT 1 FROM public.users u WHERE u.id = officer AND u.role IN ('COLLECTION_MANAGER', 'CLAIMS_OFFICER'))), false)
$$;
GRANT EXECUTE ON FUNCTION app.reads_as_delegate(uuid) TO legarec_staff, legarec_definer;
REVOKE EXECUTE ON FUNCTION app.reads_as_delegate(uuid) FROM PUBLIC;

-- Any Director gives or withdraws. A delegation given by a Director who left still holds (question 379): given again, it
-- is already open.
CREATE OR REPLACE FUNCTION app.set_delegation(wanted delegation_kind, holder user_role, active boolean) RETURNS uuid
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

-- A Director who takes office while others are in office keeps every delegation. The one who takes office when none was
-- left ends those that fell with the last one, and decides again; the first one gives them all, as before.
CREATE OR REPLACE FUNCTION app.open_delegations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE' AND u.id <> NEW.id) THEN
    UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = NEW.id WHERE withdrawn_at IS NULL AND granted_by <> NEW.id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.delegations) THEN
    INSERT INTO public.delegations (kind, delegate_role, granted_by)
    VALUES ('TECHNICAL', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'COLLECTION_MANAGER', NEW.id);
  END IF;
  RETURN NULL;
END
$$;

-- As before (migration 20261207235900_several_directors), with the delegations open while a Director is in office.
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
    WHERE d.withdrawn_at IS NULL AND d.delegate_role = known.role
      AND EXISTS (SELECT 1 FROM public.users director WHERE director.role = 'DIRECTOR' AND director.status = 'ACTIVE')
    ORDER BY 1);
END
$$;

-- As before (migration 20261125110000_foundation), on behalf of the Director when the Developer reads for them.
CREATE OR REPLACE FUNCTION app.note_consultation(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'CASE_VIEWED', 'Dossier consulté', app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c
  WHERE c.id = target AND app.can_read_case(c.officer_id) AND NOT app.can_act_on_case(c.officer_id)
    -- One line an hour, however many times the screen is refreshed.
    AND NOT EXISTS (
      SELECT 1 FROM public.case_events e
      WHERE e.case_id = target AND e.kind = 'CASE_VIEWED' AND e.actor_id = app.actor_id() AND e.occurred_at > now() - interval '1 hour'
    );
END
$$;

-- As before (migration 20261125230000_creditors): never to the Developer, even with the administrative delegation.
CREATE OR REPLACE FUNCTION app.creditor_iban(account uuid) RETURNS bytea LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT iban_cipher FROM public.creditor_bank_accounts WHERE id = account AND app.acts_as_director('ADMINISTRATIVE') AND app.staff_role() IS DISTINCT FROM 'DEVELOPER'
$$;

-- As before (migration 20261126180000_case_retention), for the Director alone (question 248).
CREATE OR REPLACE FUNCTION app.gdpr_erasure(target uuid, OUT cases integer, OUT digest text, OUT blockers text[], OUT homonyms integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  asked record;
BEGIN
  PERFORM app.gdpr_keeper();
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT g.debtor_id, g.status, d.kind, d.name INTO asked FROM public.gdpr_requests g JOIN public.debtors d ON d.id = g.debtor_id
  WHERE g.id = target AND g.kind = 'ERASURE';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  SELECT count(*)::integer INTO cases FROM public.cases c WHERE c.debtor_id = asked.debtor_id AND c.anonymized_at IS NULL;
  digest := app.erasure_digest(asked.debtor_id);
  blockers := app.erasure_blockers(asked.debtor_id);
  IF asked.status <> 'OPEN' THEN
    blockers := array_append(blockers, 'REQUEST_CLOSED');
  END IF;
  SELECT count(*)::integer INTO homonyms FROM public.debtors d
  WHERE asked.kind = 'INDIVIDUAL' AND d.kind = 'INDIVIDUAL' AND d.id <> asked.debtor_id AND d.anonymized_at IS NULL
    AND app.plain_name(d.name) = app.plain_name(asked.name);
END
$$;

-- As before (migration 20261127050000_anonymized_history), for the Director alone (question 248).
CREATE OR REPLACE FUNCTION app.gdpr_erase(target uuid, expected integer, expected_digest text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  asked record;
  held uuid[];
  one uuid;
BEGIN
  PERFORM app.gdpr_keeper();
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT g.debtor_id, g.status INTO asked FROM public.gdpr_requests g WHERE g.id = target AND g.kind = 'ERASURE' FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  SELECT coalesce(array_agg(mine.id), '{}') INTO held FROM (
    SELECT c.id FROM public.cases c WHERE c.debtor_id = asked.debtor_id AND c.anonymized_at IS NULL ORDER BY c.id FOR UPDATE) mine;
  IF asked.status <> 'OPEN' OR cardinality(app.erasure_blockers(asked.debtor_id)) > 0 OR cardinality(held) IS DISTINCT FROM expected
    OR app.erasure_digest(asked.debtor_id) IS DISTINCT FROM expected_digest THEN
    PERFORM app.refuse('LG409');
  END IF;
  FOREACH one IN ARRAY held LOOP
    PERFORM app.forget_case(one);
    -- Asked by the debtor: only the history of the payments and the plans stays (question 193).
    PERFORM app.forget_case_story(one);
  END LOOP;
  -- A case opened for them meanwhile: nothing is done.
  IF NOT app.forget_debtor(asked.debtor_id) THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.gdpr_requests g SET status = 'ANSWERED', answered_at = now(), answered_by = app.user_id(),
    reason = 'Données anonymisées ; quittances, factures, paiements, reversements et échéanciers signés conservés 10 ans (obligation légale), avec la seule trace de ces paiements et échéanciers dans l’historique des dossiers, sans nom.'
  WHERE g.id = target;
  PERFORM app.log('GDPR_ERASED', 'gdpr_request', target, jsonb_build_object('count', least(cardinality(held), 999)));
  RETURN cardinality(held);
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Case access rules of the team; same rules as canReadCase() and canActOnCase() of packages/contracts. The Developer reads
-- for the Director with the administrative delegation only, and never acts on a case.
CREATE OR REPLACE FUNCTION app.can_read_case(officer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(CASE (SELECT app.staff_role())
    WHEN 'DIRECTOR' THEN true
    WHEN 'COLLECTION_MANAGER' THEN officer IS NULL OR officer = app.user_id() OR app.is_claims_officer(officer)
    WHEN 'CLAIMS_OFFICER' THEN officer = app.user_id()
    WHEN 'DEVELOPER' THEN app.reads_as_delegate(officer)
    ELSE false
  END, false)
$$;
CREATE OR REPLACE FUNCTION app.can_act_on_case(officer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(CASE (SELECT app.staff_role())
    WHEN 'DIRECTOR' THEN officer = app.user_id()
    WHEN 'DEVELOPER' THEN false
    ELSE app.can_read_case(officer)
  END, false)
$$;

-- Creditors: the Developer too, while reading for the Director with the administrative delegation.
DROP POLICY staff_read ON creditors;
CREATE POLICY staff_read ON creditors FOR SELECT TO legarec_staff USING (
  (SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER')
  OR ((SELECT app.staff_role()) = 'CLAIMS_OFFICER' AND id IN (SELECT c.creditor_id FROM cases c))
  OR (SELECT app.reads_as_delegate(NULL))
);

-- The bank accounts of the creditors: as before (migrations 20261127020000_lot_l_answers, 20261205210000_two_delegations),
-- never the Developer's.
DROP POLICY staff_read ON creditor_bank_accounts;
DROP POLICY staff_change ON creditor_bank_accounts;
DROP POLICY staff_add ON creditor_bank_accounts;
CREATE POLICY staff_read ON creditor_bank_accounts FOR SELECT TO legarec_staff USING (
  (SELECT app.staff_role()) = 'DIRECTOR' OR ((SELECT app.staff_role()) = 'COLLECTION_MANAGER' AND (SELECT app.has_delegation('ADMINISTRATIVE'))));
CREATE POLICY staff_change ON creditor_bank_accounts FOR UPDATE TO legarec_staff
  USING ((SELECT app.acts_as_director('ADMINISTRATIVE')) AND (SELECT app.staff_role()) <> 'DEVELOPER')
  WITH CHECK ((SELECT app.acts_as_director('ADMINISTRATIVE')) AND (SELECT app.staff_role()) <> 'DEVELOPER');
CREATE POLICY staff_add ON creditor_bank_accounts FOR INSERT TO legarec_staff WITH CHECK (
  (SELECT app.acts_as_director('ADMINISTRATIVE')) AND (SELECT app.staff_role()) <> 'DEVELOPER' AND created_by = (SELECT app.user_id()) AND confirmed_by IS NULL
  AND on_behalf_of_id IS NOT DISTINCT FROM (SELECT app.on_behalf_of()));
