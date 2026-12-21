-- « Supprimer » a payment plan never signed (19/12/2026, user's choice): waiting for the Collection manager, the creditor
-- or the debtor, without any signature. It goes with its installments, approvals, codes, notices and notifications; the
-- history and the audit keep that it existed. A signed or closed plan is only ever cancelled, with its reason.
GRANT SELECT (plan_id) ON notifications TO legarec_definer;
GRANT DELETE ON payment_plans, installments, plan_approvals, installment_notices, plan_signature_codes, notifications TO legarec_definer;
CREATE POLICY definer_discard_plan ON notifications FOR DELETE TO legarec_definer USING (plan_id IS NOT NULL);
CREATE POLICY definer_discard_plan_read ON notifications FOR SELECT TO legarec_definer USING (plan_id IS NOT NULL);

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.discard_plan(target uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  state text;
BEGIN
  -- Locked, at the version shown, on a case the person acts on (as « Annuler le plan »).
  SELECT * INTO plan FROM app.open_plan(target, expected_version);
  SELECT p.status::text INTO state FROM public.payment_plans p WHERE p.id = target;
  IF state NOT IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR') OR EXISTS (SELECT 1 FROM public.plan_signatures s WHERE s.plan_id = target)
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
REVOKE ALL ON FUNCTION app.discard_plan(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.discard_plan(uuid, integer) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
