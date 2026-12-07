-- Several Directors and several Developers (07/12/2026); the manager stays alone. Every place that read "the" Director now
-- reads "a Director in office": a delegation holds while the Director who gave it is active, and what is told to the
-- Director is told to each of them.

DROP INDEX users_single_role;
CREATE UNIQUE INDEX users_single_manager ON users (role) WHERE role = 'COLLECTION_MANAGER' AND status <> 'DISABLED';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.is_director(person uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM public.users WHERE id = person AND role = 'DIRECTOR' AND status = 'ACTIVE'), false)
$$;

-- As before (migration 20261205210000_two_delegations): given to the role of the caller by a Director still in office.
CREATE OR REPLACE FUNCTION app.holds_delegation(wanted delegation_kind) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(EXISTS (SELECT 1 FROM public.delegations
    WHERE kind = wanted AND delegate_role = app.staff_role() AND withdrawn_at IS NULL AND app.is_director(granted_by)), false)
$$;

-- On behalf of the Director who gave the delegation acted with.
CREATE OR REPLACE FUNCTION app.on_behalf_of() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  giver uuid;
BEGIN
  IF app.setting('acting_for') IS NULL THEN
    RETURN NULL;
  END IF;
  SELECT d.granted_by INTO giver FROM public.delegations d
  WHERE d.kind = app.setting('acting_for')::public.delegation_kind AND d.delegate_role = app.staff_role() AND d.withdrawn_at IS NULL AND app.is_director(d.granted_by);
  IF giver IS NULL THEN
    RAISE EXCEPTION 'delegation withdrawn' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN giver;
END
$$;

-- Any Director gives or withdraws. The delegation of a Director who left no longer counts: it is closed before another
-- one is given in its place.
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
    UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = app.user_id()
    WHERE kind = wanted AND delegate_role = holder AND withdrawn_at IS NULL AND NOT app.is_director(granted_by);
    INSERT INTO public.delegations (kind, delegate_role, granted_by) VALUES (wanted, holder, app.user_id())
    ON CONFLICT (kind, delegate_role) WHERE withdrawn_at IS NULL DO NOTHING RETURNING id INTO changed;
  ELSE
    UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = app.user_id()
    WHERE kind = wanted AND delegate_role = holder AND withdrawn_at IS NULL RETURNING id INTO changed;
  END IF;
  RETURN changed;
END
$$;

-- A Director who takes office keeps those of the others in office; only those of a Director who left end. The first one
-- gives them all, as before.
CREATE OR REPLACE FUNCTION app.open_delegations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.delegations SET withdrawn_at = now(), withdrawn_by = NEW.id WHERE withdrawn_at IS NULL AND granted_by <> NEW.id AND NOT app.is_director(granted_by);
  IF NOT EXISTS (SELECT 1 FROM public.delegations) THEN
    INSERT INTO public.delegations (kind, delegate_role, granted_by)
    VALUES ('TECHNICAL', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'DEVELOPER', NEW.id), ('ADMINISTRATIVE', 'COLLECTION_MANAGER', NEW.id);
  END IF;
  RETURN NULL;
END
$$;

-- Told to each Director in office.
CREATE OR REPLACE FUNCTION app.tell_director(what notification_kind, by_whom uuid, about uuid, done support_action DEFAULT NULL) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.notifications (user_id, kind, action, actor_id, target_id)
  SELECT u.id, what, done, by_whom, about FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE'
$$;

-- As before (migration 20261126160000_ai_budget_alert), to each Director in office, once a month each.
CREATE OR REPLACE FUNCTION app.ai_budget_alert(budget_micro bigint) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris';
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF app.ai_spent() * 10 < budget_micro * 8 THEN
    RETURN;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ai-budget-alert', 0));
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id)
  SELECT u.id, 'AI_BUDGET'::text::notification_kind, u.id, u.id FROM public.users u
  WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE'
    AND NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = u.id AND n.kind::text = 'AI_BUDGET' AND n.created_at >= month_start);
END
$$;

-- As before (migration 20261126000000_money): a case held by any Director.
CREATE OR REPLACE FUNCTION app.ask_plan(target uuid, wanted payment_method, total integer, amounts integer[], dates date[]) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  plan uuid := app.uuid_v7();
  months integer := cardinality(amounts);
  threshold integer;
  of_director boolean;
  steps plan_step[];
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  IF months NOT BETWEEN 1 AND 60 OR cardinality(dates) <> months OR (SELECT sum(x) FROM unnest(amounts) x) <> total OR EXISTS (SELECT 1 FROM unnest(amounts) x WHERE x <= 0)
    OR dates[1] <= (now() AT TIME ZONE 'Europe/Paris')::date
    OR EXISTS (SELECT 1 FROM generate_subscripts(dates, 1) n WHERE n > 1 AND dates[n] <= dates[n - 1]) THEN
    PERFORM app.refuse('22023');
  END IF;
  threshold := coalesce((SELECT substring(s.value #>> '{}' FROM '^[0-9]{1,2}')::integer FROM public.settings s WHERE s.key = 'firm.regles.duration'), 6);
  of_director := held.officer_id IS NOT NULL AND app.is_director(held.officer_id);
  steps := CASE WHEN months <= threshold THEN '{}'::plan_step[] WHEN of_director THEN '{CREDITOR}'::plan_step[] ELSE '{COLLECTION_MANAGER,CREDITOR}'::plan_step[] END;
  INSERT INTO public.payment_plans (id, case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, on_behalf_of_id)
  VALUES (plan, target, held.creditor_id, total, months, wanted, dates[1],
    CASE coalesce(steps[1]::text, '') WHEN 'COLLECTION_MANAGER' THEN 'PENDING_MANAGER' WHEN 'CREDITOR' THEN 'WAITING_CREDITOR' ELSE 'WAITING_DEBTOR' END::plan_status,
    threshold, of_director, app.user_id(), app.on_behalf_of());
  INSERT INTO public.plan_approvals (case_id, creditor_id, plan_id, step) SELECT target, held.creditor_id, plan, step FROM unnest(steps || 'DEBTOR'::plan_step) AS step;
  INSERT INTO public.installments (case_id, creditor_id, plan_id, number, due_on, amount_cents)
  SELECT target, held.creditor_id, plan, n, dates[n], amounts[n] FROM generate_subscripts(amounts, 1) n;
  PERFORM app.add_case_event(target, 'PLAN_ASKED', 'Échéancier proposé', months || ' mensualités', 'info', true);
  PERFORM app.log('PLAN_ASKED', 'case', target, jsonb_build_object('count', least(months, 999)));
  RETURN plan;
END
$$;

-- As before (migration 20261205210000_two_delegations), with the delegations of the Directors in office.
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
    WHERE d.withdrawn_at IS NULL AND app.is_director(d.granted_by) AND d.delegate_role = known.role
    ORDER BY 1);
END
$$;

GRANT EXECUTE ON FUNCTION app.is_director(uuid) TO legarec_staff, legarec_definer;
REVOKE EXECUTE ON FUNCTION app.is_director(uuid) FROM PUBLIC;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Nothing reads "the" Director any more.
DROP FUNCTION app.director_id();
