-- No alert of the Director leaves by SMS any more (question 247, answer of the user, 07/12/2026): « notifications et
-- e-mail seulement ». The mobile « Mobile (alertes SMS) » of Mon compte goes, with what it was typed by: a number nobody
-- uses is not kept. The same alerts (each support action done by someone else on an account of the team, and the alert of
-- failures in mass on the payment portal) are now told by e-mail to each Director in office, besides the notification:
-- the clock of the worker takes those not yet told, once (emailed_at), and queues one e-mail per Director, in their name.

DROP FUNCTION app.take_director_alerts();
DROP FUNCTION app.my_alert_phone();
DROP FUNCTION app.save_alert_phone(text);
DROP TRIGGER users_forget_alert_phone ON users;
DROP FUNCTION app.forget_alert_phone();
ALTER TABLE users DROP CONSTRAINT users_alert_phone, DROP COLUMN alert_phone;

-- Those already told by SMS stay told: the column keeps its grants and its policy under its new name.
ALTER TABLE notifications RENAME COLUMN sms_at TO emailed_at;
ALTER POLICY definer_alert_sms ON notifications RENAME TO definer_alert_email;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- For the clock of the worker alone: the alerts of the last day not yet told, taken once, and one e-mail queued for each
-- active Director concerned, written in their name, carrying only how many and which kind (never who nor which account).
-- An action of the Director on their own account is not told to them. Returns how many e-mails were queued.
CREATE FUNCTION app.queue_director_alerts() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  queued integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('director-alerts', 0));
  WITH taken AS (
    UPDATE public.notifications n SET emailed_at = now() FROM public.users d
    WHERE n.user_id = d.id AND d.role = 'DIRECTOR' AND d.status = 'ACTIVE'
      AND n.kind::text IN ('SUPPORT_ACTION', 'DEBTOR_ACCESS_ALERT') AND n.emailed_at IS NULL
      AND n.created_at > now() - interval '1 day' AND (n.kind::text = 'DEBTOR_ACCESS_ALERT' OR n.actor_id IS DISTINCT FROM d.id)
    RETURNING d.id AS director, n.kind::text AS kind
  ), queued_rows AS (
    INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
    SELECT app.uuid_v7(), 'email', 'director-alert',
      jsonb_build_object('support', count(*) FILTER (WHERE t.kind = 'SUPPORT_ACTION'), 'debtorAccess', bool_or(t.kind = 'DEBTOR_ACCESS_ALERT')),
      'STAFF', t.director
    FROM taken t GROUP BY t.director
    RETURNING 1
  )
  SELECT count(*)::integer INTO queued FROM queued_rows;
  RETURN queued;
END
$$;
REVOKE ALL ON FUNCTION app.queue_director_alerts() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.queue_director_alerts() TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
