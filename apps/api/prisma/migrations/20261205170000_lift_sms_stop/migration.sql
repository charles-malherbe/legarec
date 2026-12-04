-- Lifting a STOP (lot R): when the debtor asks again for SMS, the manager, or the Director on a case of their own, lifts
-- the STOP of the number of a conversation they act on. Who and when are kept on the row (`lifted_by`, `lifted_at`) and in
-- the audit; a new « STOP » received stops the number again (the worker clears the lifting).

GRANT UPDATE (lifted_at, lifted_by) ON phone_opt_outs TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- False when the number has no STOP in force (nothing to lift, or lifted meanwhile).
CREATE FUNCTION app.lift_sms_stop(thread uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  chosen record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR app.staff_role() NOT IN ('COLLECTION_MANAGER', 'DIRECTOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.case_id, c.counterpart INTO chosen FROM public.conversations c WHERE c.id = thread AND c.kind = 'SMS';
  IF chosen.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF chosen.case_id IS NULL THEN
    IF app.staff_role() IS DISTINCT FROM 'COLLECTION_MANAGER' THEN
      PERFORM app.refuse('42501');
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.cases c WHERE c.id = chosen.case_id AND app.can_act_on_case(c.officer_id)) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.phone_opt_outs SET lifted_at = now(), lifted_by = me WHERE phone = chosen.counterpart::text AND lifted_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM app.log('SMS_STOP_LIFTED', 'conversation', chosen.id, '{}'::jsonb);
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app.lift_sms_stop(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lift_sms_stop(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
