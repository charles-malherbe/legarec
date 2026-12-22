-- « Supprimer » also takes a plan that ended without ever being signed (22/12/2026, request of the user): cancelled before
-- its signature, or expired. A plan signed or accepted, running or ended, is still never deleted: it is a proof.
GRANT SELECT (accepted_at) ON payment_plans TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.discard_plan(target uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
BEGIN
  SELECT p.case_id INTO plan
  FROM public.payment_plans p JOIN public.cases c ON c.id = p.case_id
  WHERE p.id = target AND app.can_read_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  -- Acting on the case, as « Annuler le plan »; then locked, at the version shown.
  PERFORM app.money_case(plan.case_id);
  SELECT p.case_id, p.created_at, p.months, p.status::text AS state, p.version, p.accepted_at INTO plan
  FROM public.payment_plans p WHERE p.id = target FOR UPDATE;
  IF NOT FOUND OR plan.version <> expected_version OR plan.accepted_at IS NOT NULL
    OR plan.state NOT IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'CANCELLED', 'EXPIRED')
    OR EXISTS (SELECT 1 FROM public.plan_signatures s WHERE s.plan_id = target)
    OR EXISTS (SELECT 1 FROM public.payment_plans p WHERE p.replaces_id = target) THEN
    PERFORM app.refuse('LG409');
  END IF;
  DELETE FROM public.notifications n WHERE n.plan_id = target;
  DELETE FROM public.installment_notices n WHERE n.plan_id = target;
  DELETE FROM public.plan_signature_codes c WHERE c.plan_id = target;
  DELETE FROM public.plan_approvals a WHERE a.plan_id = target;
  DELETE FROM public.installments i WHERE i.plan_id = target;
  DELETE FROM public.payment_plans p WHERE p.id = target;
  PERFORM app.add_case_event(plan.case_id, 'PLAN_DISCARDED', 'Échéancier supprimé',
    'Proposé le ' || to_char(plan.created_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY') || ', jamais signé', 'warning', true);
  PERFORM app.log('PLAN_DISCARDED', 'case', plan.case_id, jsonb_build_object('months', least(plan.months, 999)));
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
