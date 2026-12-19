-- « Développeur > Directeur », sans limite (demande de l'utilisateur du 19/12/2026, réponse « Remove the limits ») : the two
-- rules that still set the Developer below a Director (migration 20261219190000_developer_above_director) go.
-- * He acts on every case, a Director's too, in his own name (the Director keeps acting on his own).
-- * What is told to the Directors is told to him too: every notification addressed to a Director in office is copied, once,
--   to each active Developer (never his own action), and the alerts e-mailed to the Directors are e-mailed to him as well.
--   His own support actions on an account are no longer told to the Directors.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Every case: the officer no longer matters for him. Without an officer to check (NULL): he treats cases.
CREATE OR REPLACE FUNCTION app.reads_as_delegate(officer uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.real_role() = 'DEVELOPER', false)
$$;

-- Told to each Director in office; a support action of a Developer is no longer told.
CREATE OR REPLACE FUNCTION app.tell_director(what notification_kind, by_whom uuid, about uuid, done support_action DEFAULT NULL) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  INSERT INTO public.notifications (user_id, kind, action, actor_id, target_id)
  SELECT u.id, what, done, by_whom, about FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE'
    AND NOT (what = 'SUPPORT_ACTION' AND EXISTS (SELECT 1 FROM public.users a WHERE a.id = by_whom AND a.role = 'DEVELOPER'))
$$;

-- What a statement tells the Directors (one row each), told once to each active Developer, unless he did it himself.
CREATE FUNCTION app.copy_to_developers() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Nothing for a Director (the copies themselves, addressed to the Developers): nothing more, else the trigger of the
  -- statement below would run again, without end.
  IF NOT EXISTS (SELECT 1 FROM added a JOIN public.users u ON u.id = a.user_id AND u.role = 'DIRECTOR') THEN
    RETURN NULL;
  END IF;
  -- A notice a function writes to each Director about himself (actor and target are the Director: a bank feed that failed,
  -- archived templates, the AI budget) is one notice: once to each Developer, about himself. A support action is a fact:
  -- who did it and on which account stay as they are, a Director included. A kind the statement already
  -- addresses to the Developers (the alert on the debtor access) is not copied again.
  INSERT INTO public.notifications (user_id, kind, action, actor_id, target_id, ticket_id, case_id, creditor_id, case_count, plan_id, plan_decision, sending_id)
  SELECT d.id, n.kind, n.action,
    CASE WHEN n.own THEN d.id ELSE n.actor_id END, CASE WHEN n.own AND n.target_id IS NULL THEN d.id ELSE n.target_id END,
    n.ticket_id, n.case_id, n.creditor_id, n.case_count, n.plan_id, n.plan_decision, n.sending_id
  FROM (
    SELECT DISTINCT a.kind, a.action, o.own,
      CASE WHEN o.own THEN NULL ELSE a.actor_id END AS actor_id,
      CASE WHEN o.own AND a.target_id = a.user_id THEN NULL ELSE a.target_id END AS target_id,
      a.ticket_id, a.case_id, a.creditor_id, a.case_count, a.plan_id, a.plan_decision, a.sending_id
    FROM added a JOIN public.users u ON u.id = a.user_id AND u.role = 'DIRECTOR'
    CROSS JOIN LATERAL (SELECT a.actor_id IS NOT DISTINCT FROM a.user_id AND a.kind <> 'SUPPORT_ACTION' AS own) o
    WHERE a.kind NOT IN (SELECT b.kind FROM added b JOIN public.users v ON v.id = b.user_id AND v.role = 'DEVELOPER')
  ) n
  CROSS JOIN public.users d
  WHERE d.role = 'DEVELOPER' AND d.status = 'ACTIVE' AND (n.own OR n.actor_id IS DISTINCT FROM d.id);
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app.copy_to_developers() FROM PUBLIC;
-- The owner of the tables attaches the trigger.
GRANT EXECUTE ON FUNCTION app.copy_to_developers() TO legarec_owner;

-- As before (migration 20261218100000_bank_invoice_matching, with the bank alerts), the Developers e-mailed as the Directors are.
CREATE OR REPLACE FUNCTION app.queue_director_alerts() RETURNS integer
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
    WHERE n.user_id = d.id AND d.role IN ('DIRECTOR', 'DEVELOPER') AND d.status = 'ACTIVE'
      AND n.kind::text IN ('SUPPORT_ACTION', 'DEBTOR_ACCESS_ALERT', 'BANK_FEED_FAILED', 'BANK_CONSENT_ENDING') AND n.emailed_at IS NULL
      AND n.created_at > now() - interval '1 day'
      AND (n.kind::text IN ('DEBTOR_ACCESS_ALERT', 'BANK_FEED_FAILED', 'BANK_CONSENT_ENDING') OR n.actor_id IS DISTINCT FROM d.id)
    RETURNING d.id AS director, n.kind::text AS kind
  ), queued_rows AS (
    INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
    SELECT app.uuid_v7(), 'email', 'director-alert',
      jsonb_build_object('support', count(*) FILTER (WHERE t.kind = 'SUPPORT_ACTION'), 'debtorAccess', bool_or(t.kind = 'DEBTOR_ACCESS_ALERT'),
        'bankFailed', bool_or(t.kind = 'BANK_FEED_FAILED'), 'bankConsent', bool_or(t.kind = 'BANK_CONSENT_ENDING')),
      'STAFF', t.director
    FROM taken t GROUP BY t.director
    RETURNING 1
  )
  SELECT count(*)::integer INTO queued FROM queued_rows;
  RETURN queued;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CREATE TRIGGER copy_to_developers AFTER INSERT ON notifications REFERENCING NEW TABLE AS added
  FOR EACH STATEMENT EXECUTE FUNCTION app.copy_to_developers();
