-- The statuses follow what happens (request of the user, 02/01/2027).
--
-- 1. A reminder that left puts the invoices still « À traiter » of its case « En cours de traitement ».
-- 2. A promise of payment whose day has passed no longer holds: its invoices still owed go back to « En cours de
--    traitement », or « Partiellement réglée ». Asked every hour by the follow-up of the payment plans.
-- The status of the case is drawn when it is read (`SHOWN_STATUS`, apps/api/src/modules/cases/shown-status.ts).
GRANT SELECT (promise_on) ON calls TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.follow_sending() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.case_invoices i SET state = 'IN_PROGRESS'
  WHERE i.case_id = NEW.case_id AND i.state = 'TO_PROCESS' AND i.principal_paid_cents < i.principal_cents;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION app.follow_sending() FROM PUBLIC;
-- The owner of the tables attaches the trigger.
GRANT EXECUTE ON FUNCTION app.follow_sending() TO legarec_owner;

-- The last promise of the case alone counts, as for the reminders (`LAST_PROMISE`). A status given by hand once that day
-- has passed is a choice of the team: it stays.
CREATE FUNCTION app.end_passed_promises() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  changed integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.case_invoices i SET state = CASE WHEN i.principal_paid_cents > 0 THEN 'PARTIAL' ELSE 'IN_PROGRESS' END::invoice_state
  WHERE i.state = 'PROMISE' AND i.principal_paid_cents < i.principal_cents
    AND (SELECT l.promise_on FROM public.calls l WHERE l.case_id = i.case_id AND l.outcome = 'PROMISE_TO_PAY' AND l.promise_on IS NOT NULL
      ORDER BY l.qualified_at DESC LIMIT 1) < today
    AND NOT EXISTS (
      SELECT 1 FROM public.case_events e
      WHERE e.case_id = i.case_id AND e.kind = 'INVOICE_STATE_CHANGED'
        AND (e.occurred_at AT TIME ZONE 'Europe/Paris')::date > (SELECT max(l.promise_on) FROM public.calls l
          WHERE l.case_id = i.case_id AND l.outcome = 'PROMISE_TO_PAY')
    );
  GET DIAGNOSTICS changed = ROW_COUNT;
  RETURN changed;
END
$$;
REVOKE ALL ON FUNCTION app.end_passed_promises() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.end_passed_promises() TO legarec_worker;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CREATE TRIGGER follow_sending AFTER UPDATE OF status ON sendings FOR EACH ROW
  WHEN (NEW.status = 'SENT' AND OLD.status <> 'SENT' AND NEW.template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE'))
  EXECUTE FUNCTION app.follow_sending();

-- The cases already reminded: read past the policies forced on the owner, which would hide them all.
ALTER TABLE case_invoices NO FORCE ROW LEVEL SECURITY;
ALTER TABLE sendings NO FORCE ROW LEVEL SECURITY;
UPDATE case_invoices i SET state = 'IN_PROGRESS'
WHERE i.state = 'TO_PROCESS' AND i.principal_paid_cents < i.principal_cents
  AND EXISTS (SELECT 1 FROM sendings s WHERE s.case_id = i.case_id AND s.status = 'SENT' AND s.template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE'));
ALTER TABLE sendings FORCE ROW LEVEL SECURITY;
ALTER TABLE case_invoices FORCE ROW LEVEL SECURITY;
