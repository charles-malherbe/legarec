-- An e-mail that arrived without a case is linked to one by hand (30/12/2026), as an SMS already is (`app.link_sms`): by whoever
-- handles its mailbox, to a case they act on. Never a message of a creditor, of a colleague or of a mail server: an answer in a
-- conversation with a case is written to its debtor.

GRANT UPDATE (subject, attachment_name) ON exchanges TO legarec_definer;
GRANT UPDATE (subject) ON conversations TO legarec_definer;
GRANT SELECT (attachment_name) ON exchanges TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- May this conversation be linked to a case: without one yet, read by whoever asks, and its sender perhaps a debtor.
CREATE FUNCTION app.email_linkable(thread uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.conversations v
    WHERE v.id = thread AND v.kind = 'EMAIL' AND v.case_id IS NULL AND v.creditor_id IS NULL AND app.handles_mailbox(v.mailbox_id)
      AND v.counterpart::text !~* '^(mailer-daemon|postmaster)@'
      AND NOT EXISTS (SELECT 1 FROM public.creditor_contacts k WHERE k.email = v.counterpart)
      AND NOT EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.address = v.counterpart)
  )
$$;
CREATE FUNCTION app.link_email(thread uuid, target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  owner uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Held first: two colleagues never link the same conversation to two cases.
  PERFORM 1 FROM public.conversations v WHERE v.id = thread FOR UPDATE;
  IF NOT app.email_linkable(thread) THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.creditor_id INTO owner FROM public.cases c WHERE c.id = target AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id);
  IF owner IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  UPDATE public.conversations SET case_id = target, creditor_id = owner WHERE id = thread;
  UPDATE public.exchanges SET case_id = target, creditor_id = owner WHERE conversation_id = thread;
END
$$;
-- The received messages of that conversation without the access code of its debtor, for the worker alone, which opens the codes.
CREATE FUNCTION app.mask_received_email(target uuid, clean_subject text, clean_text text, clean_name text, clean_thread text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  thread uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR clean_text IS NULL OR clean_subject IS NULL OR clean_thread IS NULL OR length(clean_text) > 100000 THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.exchanges SET subject = clean_subject, text = clean_text, attachment_name = clean_name
  WHERE id = target AND direction = 'IN' RETURNING conversation_id INTO thread;
  UPDATE public.conversations SET subject = clean_thread WHERE id = thread AND subject <> clean_thread;
  RETURN thread IS NOT NULL;
END
$$;
REVOKE ALL ON FUNCTION app.email_linkable(uuid), app.link_email(uuid, uuid), app.mask_received_email(uuid, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.email_linkable(uuid), app.link_email(uuid, uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.mask_received_email(uuid, text, text, text, text) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
