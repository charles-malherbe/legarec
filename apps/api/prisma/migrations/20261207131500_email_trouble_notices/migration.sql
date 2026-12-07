-- A reminder by e-mail that Resend could not deliver, or that the debtor reported as spam, once the application has marked
-- the address as wrong (questions 224 and 226, 07/12/2026): told in the application to the colleague in charge of the case,
-- who has to find another way to reach the debtor. Until now only the history of the case said it. Written by the worker
-- with the event of Resend, in its transaction. Neither an address nor a reason in the row: the kind and the case, as the
-- other notifications of a case.

ALTER TYPE notification_kind ADD VALUE 'EMAIL_BOUNCED';
ALTER TYPE notification_kind ADD VALUE 'EMAIL_COMPLAINED';
ALTER TABLE notifications DROP CONSTRAINT notifications_case,
  ADD CONSTRAINT notifications_case CHECK (case_id IS NULL OR (creditor_id IS NOT NULL
    AND kind::text IN ('CASE_ASSIGNED', 'PLAN_DECIDED', 'DEBTOR_BLOCKED', 'SENDING_FAILED', 'EMAIL_BOUNCED', 'EMAIL_COMPLAINED')));

GRANT CREATE ON SCHEMA app TO legarec_definer;
CREATE POLICY definer_read_email_trouble ON notifications FOR SELECT TO legarec_definer USING (kind::text IN ('EMAIL_BOUNCED', 'EMAIL_COMPLAINED'));
SET LOCAL ROLE legarec_definer;
-- For the worker alone, about a line whose address has just been marked as wrong. Told to the officer of the case, or to
-- the Responsable when the case has none or its officer has left the firm (the trigger of the substitutes tells whoever
-- replaces them). Nobody is told about a case closed or anonymized since. Five cases an hour are named to a colleague,
-- then a single notice says that other addresses have been marked as wrong, until it is read: a domain that refuses
-- everything does not bury the other notifications.
CREATE FUNCTION app.tell_email_trouble(target uuid, complaint boolean) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about uuid;
  creditor uuid;
  officer uuid;
  recipient uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.case_id, s.creditor_id, c.officer_id INTO about, creditor, officer
  FROM public.sendings s JOIN public.cases c ON c.id = s.case_id
  WHERE s.id = target AND c.closed_on IS NULL AND app.case_writable(s.case_id);
  IF about IS NULL THEN
    RETURN;
  END IF;
  SELECT u.id INTO recipient FROM public.users u WHERE u.id = officer AND u.status = 'ACTIVE';
  IF recipient IS NULL THEN
    SELECT u.id INTO recipient FROM public.users u WHERE u.role = 'COLLECTION_MANAGER' AND u.status = 'ACTIVE';
  END IF;
  IF recipient IS NULL THEN
    RETURN;
  END IF;
  -- One at a time per colleague: the count below is exact.
  PERFORM pg_advisory_xact_lock(hashtextextended('email-trouble-notice:' || recipient::text, 0));
  IF (SELECT count(*) FROM public.notifications n WHERE n.user_id = recipient AND n.kind::text IN ('EMAIL_BOUNCED', 'EMAIL_COMPLAINED')
      AND n.case_id IS NOT NULL AND n.created_at > now() - interval '1 hour') < 5 THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
    VALUES (recipient, (CASE WHEN complaint THEN 'EMAIL_COMPLAINED' ELSE 'EMAIL_BOUNCED' END)::text::public.notification_kind,
      recipient, recipient, about, creditor, 1);
  ELSIF NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = recipient AND n.kind::text IN ('EMAIL_BOUNCED', 'EMAIL_COMPLAINED')
      AND n.case_id IS NULL AND n.read_at IS NULL AND n.created_at > now() - interval '1 hour') THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id) VALUES (recipient, 'EMAIL_BOUNCED'::text::public.notification_kind, recipient, recipient);
  END IF;
END
$$;
GRANT EXECUTE ON FUNCTION app.tell_email_trouble(uuid, boolean) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
