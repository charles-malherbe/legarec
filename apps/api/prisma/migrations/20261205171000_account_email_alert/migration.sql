-- An e-mail of an account that did not leave (Resend refused it, or nothing clear came back, or its template could not be
-- written) is told in the application to the Developer, as the other problems of the server: one a day, whatever the
-- number. Neither the person, nor the address, nor the kind of e-mail: the outbox keeps the code of the task, and the person
-- asks again (« Mot de passe oublié », a new invitation).
ALTER TYPE notification_kind ADD VALUE 'ACCOUNT_EMAIL_FAILED';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261128070000_operations_alerts), with one more problem.
CREATE OR REPLACE FUNCTION app.operations_alert(wanted text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted IS NULL OR wanted NOT IN ('FILES_SWEEP', 'ANTIVIRUS_DOWN', 'ACCOUNT_EMAIL_FAILED') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('operations-alert:' || wanted, 0));
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.kind::text = wanted AND n.created_at > now() - interval '1 day') THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id)
  SELECT u.id, wanted::public.notification_kind, u.id, u.id FROM public.users u WHERE u.role = 'DEVELOPER' AND u.status = 'ACTIVE';
  RETURN FOUND;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
CREATE POLICY definer_read_account_email_alert ON notifications FOR SELECT TO legarec_definer USING (kind::text = 'ACCOUNT_EMAIL_FAILED');
