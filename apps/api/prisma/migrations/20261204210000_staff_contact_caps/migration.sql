-- Caps of contacts on the messages of the team (question 241, rules of the API: « par débiteur, tous créanciers
-- confondus, sur tous les envois »). An SMS or an e-mail a colleague writes to a debtor counts in the cap of its channel,
-- with the reminders; an answer to a message received from that conversation less than 7 days before is exempted, and
-- does not count. Beyond the cap: refused, unless the Collection manager or the Director (on the cases they act on)
-- gives a reason, kept on the message (question 214).

ALTER TABLE exchanges ADD COLUMN cap_override_reason text
  CHECK (char_length(btrim(cap_override_reason)) BETWEEN 10 AND 500 AND cap_override_reason !~ '[[:cntrl:]]');
GRANT SELECT (cap_override_reason) ON exchanges TO legarec_staff;
GRANT SELECT (id, conversation_id, case_id, channel, direction, state, author_id, occurred_at, cap_override_reason), UPDATE (cap_override_reason)
  ON exchanges TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What was sent to a debtor on a channel between two days of Paris: reminders and letters (sendings), and the messages of
-- the team that are not answers of less than 7 days. `leaving`: a message being queued, not counted. No grant: called by
-- the functions below only.
CREATE FUNCTION app.debtor_contacts(person uuid, wanted text, from_day date, to_day date, leaving uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (SELECT count(*)::integer FROM public.sendings s JOIN public.cases c ON c.id = s.case_id
      WHERE c.debtor_id = person AND (s.status <> 'FAILED' OR s.confirmed_at IS NOT NULL)
        AND ((wanted = 'EMAIL' AND s.channel = 'EMAIL') OR (wanted = 'LETTER' AND s.channel IN ('LETTER', 'REGISTERED_LETTER')))
        AND (coalesce(s.sent_at, s.confirmed_at, s.created_at) AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day)
    + (SELECT count(*)::integer FROM public.exchanges e JOIN public.cases c ON c.id = e.case_id
      WHERE c.debtor_id = person AND e.direction = 'OUT' AND e.channel::text = wanted AND e.state::text <> 'FAILED'
        AND e.id IS DISTINCT FROM leaving
        AND (e.occurred_at AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day
        AND NOT EXISTS (SELECT 1 FROM public.exchanges r WHERE r.conversation_id = e.conversation_id AND r.direction = 'IN'
          AND r.occurred_at BETWEEN e.occurred_at - interval '7 days' AND e.occurred_at))
$$;
REVOKE ALL ON FUNCTION app.debtor_contacts(uuid, text, date, date, uuid) FROM PUBLIC;

-- As before, and the messages of the team now count.
CREATE OR REPLACE FUNCTION app.sent_contacts(target uuid, wanted text, from_day date, to_day date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  person uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR wanted NOT IN ('EMAIL', 'LETTER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.debtor_id INTO person FROM public.cases c WHERE c.id = target AND app.can_act_on_case(c.officer_id);
  IF person IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('contacts:' || person::text, 0));
  RETURN app.debtor_contacts(person, wanted, from_day, to_day, NULL);
END
$$;

-- A message of the team just queued (app.queue_staff_sms, app.queue_staff_email), checked against the cap of its channel
-- in the same transaction: refused beyond the cap (LGCAP, the request is taken back whole, the message with it),
-- 'OVERRIDDEN' keeps the reason on it, NULL lets it go (no case, an answer of less than 7 days, or under the cap). The cap and the week come from the
-- settings, read by the API (contact-rules.ts). Held under the lock of the debtor until the end of the transaction.
CREATE FUNCTION app.check_message_cap(made uuid, cap integer, from_day date, to_day date, reason text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found record;
  person uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR cap IS NULL OR cap < 1 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT e.id, e.case_id, e.conversation_id, e.channel::text AS channel, e.occurred_at INTO found FROM public.exchanges e
  WHERE e.id = made AND e.direction = 'OUT' AND e.state = 'QUEUED' AND e.author_id = app.user_id() AND e.channel::text IN ('EMAIL', 'SMS');
  IF found.id IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  IF found.case_id IS NULL OR EXISTS (SELECT 1 FROM public.exchanges r WHERE r.conversation_id = found.conversation_id AND r.direction = 'IN'
      AND r.occurred_at BETWEEN found.occurred_at - interval '7 days' AND found.occurred_at) THEN
    RETURN NULL;
  END IF;
  SELECT c.debtor_id INTO person FROM public.cases c WHERE c.id = found.case_id;
  PERFORM pg_advisory_xact_lock(hashtextextended('contacts:' || person::text, 0));
  IF app.debtor_contacts(person, found.channel, from_day, to_day, made) < cap THEN
    RETURN NULL;
  END IF;
  IF reason IS NULL THEN
    PERFORM app.refuse('LGCAP');
  END IF;
  -- The manager, or the Director on a case they act on (the message itself was refused otherwise).
  IF app.staff_role() IS DISTINCT FROM 'COLLECTION_MANAGER' AND app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.exchanges SET cap_override_reason = reason WHERE id = made;
  RETURN 'OVERRIDDEN';
END
$$;
REVOKE ALL ON FUNCTION app.check_message_cap(uuid, integer, date, date, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.check_message_cap(uuid, integer, date, date, text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
