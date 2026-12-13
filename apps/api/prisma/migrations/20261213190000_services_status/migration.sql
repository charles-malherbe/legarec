-- « État des services » of the help page (13/12/2026): what each service is known to be doing, for every member of the
-- team, from what the database and the worker already know. Nothing here calls a provider. Booleans and closed codes
-- only: never a row, a key, a value of a setting, an address nor what a provider answered.

-- When the tasks were settled and how they failed, read by the function below alone: never the payload, nor the author.
GRANT SELECT (queue, name, run_at, created_at, published_at, done_at, failed_at, failure) ON outbox TO legarec_definer;
CREATE POLICY definer_read_status ON outbox FOR SELECT TO legarec_definer USING (true);
-- The files received that wait for the antivirus: a few rows at most.
CREATE INDEX documents_scan_pending ON documents (created_at) WHERE scan_status = 'PENDING';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- For any member of the team. The keys: whether each one is in the vault and valid. The tasks: whether a task due for 5
-- minutes is still unpublished (the worker or Valkey is away), and, for each service, how its last task settled within the
-- hour ended: KEY_REFUSED, BUSY or FAILING when the provider itself failed; NULL when it worked, or when it refused one
-- message only (an address, a number). The assistant: FAILING or LIMIT (budget of the month spent) for its last call within
-- the hour. Then the mailboxes in error or no longer read, 3CX no longer read, the files received still unread by the
-- antivirus, and the alert of the antivirus of the last day.
CREATE FUNCTION app.services_status(
  OUT resend_key boolean, OUT letters_key boolean, OUT sms_key boolean, OUT ovh_keys boolean, OUT telephony_keys boolean,
  OUT telephony_address boolean, OUT hunter_key boolean, OUT ai_key boolean, OUT tasks_waiting boolean,
  OUT emails_trouble text, OUT letters_trouble text, OUT sms_trouble text, OUT mailboxes_trouble text, OUT checks_trouble text,
  OUT ai_trouble text, OUT mailbox_failed boolean, OUT mailbox_not_read boolean, OUT telephony_silent boolean,
  OUT files_waiting boolean, OUT antivirus_silent boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  present text[];
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT coalesce(array_agg(DISTINCT s.name::text), '{}') INTO present FROM public.vault_secrets s
  WHERE s.status = 'VALID' AND s.value_cipher IS NOT NULL AND s.name::text IN ('RESEND_API_KEY', 'MYSENDINGBOX_API_KEY', 'SMSPARTNER_API_KEY',
    'OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY', 'TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET', 'HUNTER_API_KEY', 'IA_API_KEY');
  resend_key := 'RESEND_API_KEY' = ANY (present);
  -- The `live_` key: the letters are real only with it.
  letters_key := 'MYSENDINGBOX_API_KEY' = ANY (present);
  sms_key := 'SMSPARTNER_API_KEY' = ANY (present);
  ovh_keys := ARRAY['OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY'] <@ present;
  telephony_keys := ARRAY['TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET'] <@ present;
  hunter_key := 'HUNTER_API_KEY' = ANY (present);
  ai_key := 'IA_API_KEY' = ANY (present);
  -- The address of 3CX as the worker reads it: whether it is one, never what it is.
  telephony_address := coalesce((SELECT st.value #>> '{}' FROM public.settings st WHERE st.key = 'technical.secrets.instance'), '')
    ~ '^https://[^/?#\s]+$';
  tasks_waiting := EXISTS (SELECT 1 FROM public.outbox o
    WHERE o.published_at IS NULL AND o.done_at IS NULL AND o.failed_at IS NULL AND coalesce(o.run_at, o.created_at) < now() - interval '5 minutes');
  WITH settled AS (
    SELECT
      CASE
        WHEN o.queue = 'email' OR (o.queue = 'reminders' AND o.name = 'case-reminder') THEN 'EMAILS'
        WHEN o.queue = 'letter' OR (o.queue = 'reminders' AND o.name = 'case-letter')
          OR (o.queue = 'maintenance' AND o.name IN ('letter-refresh', 'imported-letter')) THEN 'LETTERS'
        WHEN o.queue = 'sms' THEN 'SMS'
        WHEN o.queue = 'staff-email' THEN 'MAILBOXES'
        WHEN o.queue = 'checks' THEN 'EMAIL_CHECKS'
      END AS service,
      CASE
        WHEN o.failure IN ('PROVIDER_KEY_REFUSED', 'HUNTER_KEY_REFUSED') THEN 'KEY_REFUSED'
        WHEN o.failure IN ('PROVIDER_BUSY', 'SMS_BUSY') THEN 'BUSY'
        WHEN o.failure IN ('PROVIDER_FAILED', 'PROVIDER_UNREACHABLE', 'UNCERTAIN', 'TASK_FAILED', 'SMS_UNREACHABLE', 'SMTP_REFUSED',
          'HUNTER_UNREACHABLE', 'HUNTER_FAILED') THEN 'FAILING'
      END AS trouble,
      coalesce(o.failed_at, o.done_at) AS settled_at
    FROM public.outbox o
    WHERE coalesce(o.failed_at, o.done_at) > now() - interval '1 hour'
  ), latest AS (
    SELECT DISTINCT ON (service) service, trouble FROM settled WHERE service IS NOT NULL ORDER BY service, settled_at DESC
  )
  SELECT max(l.trouble) FILTER (WHERE l.service = 'EMAILS'), max(l.trouble) FILTER (WHERE l.service = 'LETTERS'),
    max(l.trouble) FILTER (WHERE l.service = 'SMS'), max(l.trouble) FILTER (WHERE l.service = 'MAILBOXES'),
    max(l.trouble) FILTER (WHERE l.service = 'EMAIL_CHECKS')
  INTO emails_trouble, letters_trouble, sms_trouble, mailboxes_trouble, checks_trouble
  FROM latest l;
  SELECT CASE a.outcome::text WHEN 'FAILED' THEN 'FAILING' WHEN 'OVER_BUDGET' THEN 'LIMIT' END INTO ai_trouble
  FROM (
    SELECT s.outcome, s.created_at FROM public.ai_suggestions s WHERE s.created_at > now() - interval '1 hour'
    UNION ALL SELECT i.outcome, i.created_at FROM public.ai_import_columns i WHERE i.created_at > now() - interval '1 hour'
    UNION ALL SELECT r.outcome, r.created_at FROM public.ai_report_comments r WHERE r.created_at > now() - interval '1 hour'
  ) a ORDER BY a.created_at DESC LIMIT 1;
  mailbox_failed := EXISTS (SELECT 1 FROM public.mailboxes m WHERE m.removed_at IS NULL AND m.ovh_state = 'FAILED');
  -- Read every 5 minutes by the worker, once it has been read once.
  mailbox_not_read := EXISTS (SELECT 1 FROM public.mailboxes m
    WHERE m.removed_at IS NULL AND m.ovh_state = 'DONE' AND (m.password_cipher IS NOT NULL OR m.protected)
      AND m.last_synced_at < now() - interval '30 minutes');
  -- Read every 15 seconds while 3CX answers.
  telephony_silent := coalesce((SELECT max(p.read_at) FROM public.extension_presence p) < now() - interval '2 minutes', false);
  -- Within the day: a file that will never be read stops being news.
  files_waiting := EXISTS (SELECT 1 FROM public.documents d
    WHERE d.scan_status = 'PENDING' AND d.purged_at IS NULL AND d.created_at < now() - interval '15 minutes' AND d.created_at > now() - interval '1 day');
  antivirus_silent := EXISTS (SELECT 1 FROM public.notifications n WHERE n.kind::text = 'ANTIVIRUS_DOWN' AND n.created_at > now() - interval '1 day');
END
$$;
REVOKE EXECUTE ON FUNCTION app.services_status() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.services_status() TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
