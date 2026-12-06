-- The news of the cases of a colleague who is away, told to their substitute as an assignment already is (question 91,
-- and the promise of « Mon compte »): the same neutral notice, never the case. Facts only, as every notification.

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (target_id) ON notifications TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Away on that day in Paris, to a substitute still in the firm who holds cases, and who did not cause the news. One unread
-- notice at a time per colleague away: it names nothing, a second would say no more.
CREATE FUNCTION app.tell_substitute() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  substitute uuid;
BEGIN
  SELECT s.id INTO substitute
  FROM public.users a JOIN public.users s ON s.id = a.substitute_id
  WHERE a.id = NEW.user_id AND (now() AT TIME ZONE 'Europe/Paris')::date BETWEEN a.absent_from AND a.absent_until
    AND s.id <> a.id AND s.id IS DISTINCT FROM app.user_id() AND s.status = 'ACTIVE' AND s.role IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
  IF substitute IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('substitute-notice:' || substitute::text || ':' || NEW.user_id::text, 0));
  IF NOT EXISTS (
    SELECT 1 FROM public.notifications n
    WHERE n.user_id = substitute AND n.kind::text = 'SUBSTITUTE_NOTICE' AND n.target_id = NEW.user_id AND n.read_at IS NULL
  ) THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_count) VALUES (substitute, 'SUBSTITUTE_NOTICE', NEW.user_id, NEW.user_id, 1);
  END IF;
  RETURN NULL;
END
$$;
GRANT EXECUTE ON FUNCTION app.tell_substitute() TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Every notification about a case of the colleague (a payment plan decided by the creditor, the access of a debtor blocked,
-- a reminder that has not left), and the notice that other reminders have not left, which names none. Not the assignment:
-- app.assign_cases() tells the substitute itself.
CREATE TRIGGER notifications_tell_substitute AFTER INSERT ON notifications FOR EACH ROW
  WHEN (NEW.kind::text <> 'CASE_ASSIGNED' AND (NEW.case_id IS NOT NULL OR NEW.kind::text = 'SENDING_FAILED'))
  EXECUTE FUNCTION app.tell_substitute();
