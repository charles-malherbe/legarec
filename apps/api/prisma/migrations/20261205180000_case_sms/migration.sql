-- An SMS written from a case to one of its numbers (lot T, payment link): the conversation of that number on the case,
-- opened when there is none, and the message queued for the worker as an answer of the team (`app.queue_staff_sms`).
-- Only a number recorded on the case, still valid; never one that answered STOP.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.queue_case_sms(target_case uuid, recipient text, body text) RETURNS TABLE (exchange uuid, refusal text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  found_creditor uuid;
  conversation uuid;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR length(body) NOT BETWEEN 1 AND 1600 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.creditor_id INTO found_creditor FROM public.cases c
  WHERE c.id = target_case AND app.can_act_on_case(c.officer_id) AND c.closed_on IS NULL AND c.anonymized_at IS NULL;
  IF found_creditor IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Only a number of the case: never a third party.
  IF NOT EXISTS (SELECT 1 FROM public.case_contacts k WHERE k.case_id = target_case AND k.kind = 'PHONE' AND k.invalidated_at IS NULL
      AND k.value_normalized = recipient) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF EXISTS (SELECT 1 FROM public.phone_opt_outs o WHERE o.phone = recipient AND o.lifted_at IS NULL) THEN
    RETURN QUERY SELECT NULL::uuid, 'STOPPED'::text;
    RETURN;
  END IF;
  SELECT c.id INTO conversation FROM public.conversations c
  WHERE c.kind = 'SMS' AND c.case_id = target_case AND c.counterpart = recipient ORDER BY c.id LIMIT 1;
  IF conversation IS NULL THEN
    conversation := app.uuid_v7();
    INSERT INTO public.conversations (id, kind, case_id, creditor_id, counterpart, counterpart_name, subject, unread)
    VALUES (conversation, 'SMS', target_case, found_creditor, recipient, '', '', false);
  END IF;
  made := app.uuid_v7();
  INSERT INTO public.exchanges (id, conversation_id, case_id, creditor_id, channel, direction, state, author_id, on_behalf_of_id, counterpart, text)
  VALUES (made, conversation, target_case, found_creditor, 'SMS', 'OUT', 'QUEUED', me, app.on_behalf_of(), recipient, body);
  UPDATE public.conversations SET last_message_at = now(), unread = false, read_at = now() WHERE id = conversation;
  RETURN QUERY SELECT made, NULL::text;
END
$$;

GRANT EXECUTE ON FUNCTION app.queue_case_sms(uuid, text, text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
