-- Repeated refusals of `POST /hooks/resend`, told in the application to the Developer: signatures refused (a secret pasted
-- wrong, or someone knocking), or the limit by network reached. Counted in Valkey by the API, which calls this once an
-- episode, in a transaction of its own: the one of the request is rolled back with its refusal. One a day for each,
-- whatever calls it. Neither an address, nor a count, nor the secret: the journal of the API says « webhook refused ».
ALTER TYPE notification_kind ADD VALUE 'RESEND_HOOK_REFUSED';
ALTER TYPE notification_kind ADD VALUE 'RESEND_HOOK_BUSY';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.hook_alert(wanted text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'HOOK' OR wanted IS NULL OR wanted NOT IN ('RESEND_HOOK_REFUSED', 'RESEND_HOOK_BUSY') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hook-alert:' || wanted, 0));
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.kind::text = wanted AND n.created_at > now() - interval '1 day') THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id)
  SELECT u.id, wanted::public.notification_kind, u.id, u.id FROM public.users u WHERE u.role = 'DEVELOPER' AND u.status = 'ACTIVE';
  RETURN FOUND;
END
$$;

GRANT EXECUTE ON FUNCTION app.hook_alert(text) TO legarec_hook;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
CREATE POLICY definer_read_hook_alert ON notifications FOR SELECT TO legarec_definer USING (kind::text IN ('RESEND_HOOK_REFUSED', 'RESEND_HOOK_BUSY'));
