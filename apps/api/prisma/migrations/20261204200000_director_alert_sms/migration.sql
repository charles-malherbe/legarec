-- The Director told by SMS (questions 113 and 114, lot R): each support action done by someone else on an account of the
-- team, and each alert of failures in mass on the payment portal, besides the notification in the application. The
-- mobile is « Mobile (alertes SMS) » of Mon compte (maquette Compte), typed by the Director alone: the team reads the
-- accounts of the others (policy staff_read), so it is given no right on this column, and two functions read and write
-- one's own. Nobody else can change where the alerts go, nor stop them: the worker takes them (sms_at) and sends them.

ALTER TABLE users
  ADD COLUMN alert_phone text,
  ADD CONSTRAINT users_alert_phone CHECK (alert_phone IS NULL OR (role = 'DIRECTOR' AND alert_phone ~ '^0[67][0-9]{8}$'));
ALTER TABLE notifications ADD COLUMN sms_at timestamptz(3);

-- A disabled account keeps no number.
CREATE FUNCTION app.forget_alert_phone() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'DISABLED' THEN
    NEW.alert_phone := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER users_forget_alert_phone BEFORE UPDATE OF status ON users FOR EACH ROW EXECUTE FUNCTION app.forget_alert_phone();

GRANT SELECT (alert_phone), UPDATE (alert_phone) ON users TO legarec_definer;
GRANT SELECT (id, user_id, kind, action, actor_id, created_at, sms_at), UPDATE (sms_at) ON notifications TO legarec_definer;
CREATE POLICY definer_alert_sms ON notifications FOR UPDATE TO legarec_definer USING (true) WITH CHECK (true);
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Their own, for the Director signed in themself: never through a delegation.
CREATE FUNCTION app.my_alert_phone() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.alert_phone FROM public.users u WHERE u.id = app.user_id() AND app.staff_role() = 'DIRECTOR' AND app.on_behalf_of() IS NULL
$$;
-- True when it changed. Refused to anyone but the Director themself.
CREATE FUNCTION app.save_alert_phone(chosen text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' OR app.on_behalf_of() IS NOT NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.users u SET alert_phone = chosen WHERE u.id = app.user_id() AND u.alert_phone IS DISTINCT FROM chosen;
  RETURN FOUND;
END
$$;
-- For the worker alone: the alerts of the last day not yet sent, taken once (one SMS for all of them), with the mobile.
-- An action of the Director on their own account is not told to them; nothing is taken while there is no mobile.
CREATE FUNCTION app.take_director_alerts() RETURNS TABLE (phone text, kind text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('director-alerts', 0));
  RETURN QUERY
  WITH director AS (
    SELECT u.id, u.alert_phone FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE' AND u.alert_phone IS NOT NULL
  ), taken AS (
    UPDATE public.notifications n SET sms_at = now() FROM director d
    WHERE n.user_id = d.id AND n.kind::text IN ('SUPPORT_ACTION', 'DEBTOR_ACCESS_ALERT') AND n.sms_at IS NULL
      AND n.created_at > now() - interval '1 day' AND (n.kind::text = 'DEBTOR_ACCESS_ALERT' OR n.actor_id IS DISTINCT FROM d.id)
    RETURNING d.alert_phone, n.kind::text AS kind
  )
  SELECT t.alert_phone, t.kind FROM taken t;
END
$$;
REVOKE ALL ON FUNCTION app.my_alert_phone(), app.save_alert_phone(text), app.take_director_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.my_alert_phone(), app.save_alert_phone(text) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.take_director_alerts() TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
