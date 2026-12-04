-- SMS of the team (lot R, third part): received on the SMS account of OVH, read by the worker, and the answers of a
-- collaborator, sent by the worker. A conversation by number (`counterpart`, written 06…, or +… abroad); of the case whose
-- phone it is, or without a case, for the manager alone, who links it to a case. « STOP » stops every SMS to that number.

ALTER TABLE conversations ADD COLUMN read_at timestamptz(3);
-- An SMS is written once, by the identifier OVH gave it.
CREATE UNIQUE INDEX exchanges_sms_message ON exchanges (message_id) WHERE channel = 'SMS' AND message_id IS NOT NULL;
CREATE INDEX conversations_counterpart ON conversations (kind, counterpart, last_message_at DESC);

CREATE TABLE phone_opt_outs (
  phone text PRIMARY KEY CHECK (phone ~ '^(0[1-9][0-9]{8}|\+[1-9][0-9]{6,14})$'),
  stopped_at timestamptz(3) NOT NULL DEFAULT now(),
  lifted_at timestamptz(3),
  lifted_by uuid REFERENCES users (id)
);
CALL app.secure('phone_opt_outs');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, kind, case_id, creditor_id, counterpart) ON conversations TO legarec_definer;
GRANT UPDATE (case_id, creditor_id, unread, read_at) ON conversations TO legarec_definer;
GRANT UPDATE (case_id, creditor_id) ON exchanges TO legarec_definer;
GRANT SELECT (phone, lifted_at) ON phone_opt_outs TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- An answer of whoever asks, by SMS, queued for the worker: on a case they act on, or, without a case, by the manager.
-- Answers the exchange, or the refusal STOPPED (the number answered STOP).
CREATE FUNCTION app.queue_staff_sms(thread uuid, body text) RETURNS TABLE (exchange uuid, refusal text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  found record;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR length(body) NOT BETWEEN 1 AND 1600 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.case_id, c.creditor_id, c.counterpart INTO found FROM public.conversations c WHERE c.id = thread AND c.kind = 'SMS';
  IF found.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF found.case_id IS NULL THEN
    IF app.staff_role() IS DISTINCT FROM 'COLLECTION_MANAGER' THEN
      PERFORM app.refuse('42501');
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.cases c WHERE c.id = found.case_id AND app.can_act_on_case(c.officer_id)) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.phone_opt_outs o WHERE o.phone = found.counterpart::text AND o.lifted_at IS NULL) THEN
    RETURN QUERY SELECT NULL::uuid, 'STOPPED'::text;
    RETURN;
  END IF;
  made := app.uuid_v7();
  INSERT INTO public.exchanges (id, conversation_id, case_id, creditor_id, channel, direction, state, author_id, on_behalf_of_id, counterpart, text)
  VALUES (made, found.id, found.case_id, found.creditor_id, 'SMS', 'OUT', 'QUEUED', me, app.on_behalf_of(), found.counterpart, body);
  UPDATE public.conversations SET last_message_at = now(), unread = false, read_at = now() WHERE id = found.id;
  RETURN QUERY SELECT made, NULL::text;
END
$$;

-- An SMS of an unknown number, linked to a case by the manager: the conversation and what it holds go to that case.
CREATE FUNCTION app.link_sms(thread uuid, target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  owner uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() IS DISTINCT FROM 'COLLECTION_MANAGER' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = thread AND c.kind = 'SMS') THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = thread AND c.case_id IS NOT NULL) THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.creditor_id INTO owner FROM public.cases c WHERE c.id = target AND c.anonymized_at IS NULL AND app.can_read_case(c.officer_id);
  IF owner IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  UPDATE public.conversations SET case_id = target, creditor_id = owner WHERE id = thread;
  UPDATE public.exchanges SET case_id = target, creditor_id = owner WHERE conversation_id = thread;
END
$$;

-- The keys of the SMS account, for the worker alone.
CREATE FUNCTION app.ovh_sms_keys() RETURNS TABLE (name text, id uuid, value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT DISTINCT ON (s.name) s.name::text, s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name IN ('OVH_SMS_APP_KEY', 'OVH_SMS_APP_SECRET', 'OVH_SMS_CONSUMER_KEY', 'OVH_SMS_SERVICE_NAME') AND s.status = 'VALID' AND s.value_cipher IS NOT NULL
  ORDER BY s.name, s.created_at DESC;
END
$$;
GRANT EXECUTE ON FUNCTION app.queue_staff_sms(uuid, text), app.link_sms(uuid, uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.ovh_sms_keys() TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Without a case, an SMS is read and answered by the manager alone.
CREATE POLICY staff_read_sms ON conversations FOR SELECT TO legarec_staff
  USING (kind = 'SMS' AND case_id IS NULL AND (SELECT app.staff_role()) = 'COLLECTION_MANAGER');
CREATE POLICY staff_update_sms ON conversations FOR UPDATE TO legarec_staff
  USING (kind = 'SMS' AND case_id IS NULL AND (SELECT app.staff_role()) = 'COLLECTION_MANAGER')
  WITH CHECK (kind = 'SMS' AND case_id IS NULL AND (SELECT app.staff_role()) = 'COLLECTION_MANAGER');
CREATE POLICY staff_read_sms ON exchanges FOR SELECT TO legarec_staff
  USING (channel = 'SMS' AND case_id IS NULL AND (SELECT app.staff_role()) = 'COLLECTION_MANAGER');
GRANT SELECT (read_at) ON conversations TO legarec_staff;
GRANT UPDATE (read_at) ON conversations TO legarec_staff;

CREATE POLICY staff_read ON phone_opt_outs FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
GRANT SELECT (phone, stopped_at, lifted_at) ON phone_opt_outs TO legarec_staff;
CREATE POLICY definer_all ON phone_opt_outs TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY worker_all ON phone_opt_outs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (phone, stopped_at, lifted_at), INSERT (phone, stopped_at), UPDATE (stopped_at, lifted_at, lifted_by) ON phone_opt_outs TO legarec_worker;
GRANT SELECT (read_at) ON conversations TO legarec_worker;
GRANT SELECT (channel, occurred_at) ON exchanges TO legarec_worker;
