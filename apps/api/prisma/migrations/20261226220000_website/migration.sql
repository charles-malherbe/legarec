-- The public site of the firm, www.legarec.fr (request of the user, 26/12/2026): what it reads of the settings before anyone
-- is known, and its contact form, sent by the worker with Resend to the address of Paramètres techniques › Site vitrine.

-- « Formulaire du site » : a message that does not leave is told to the Developer. A value of the type once this migration
-- is over: below, only its text is compared.
ALTER TYPE notification_kind ADD VALUE 'CONTACT_EMAIL_FAILED';
CREATE POLICY definer_read_contact_alert ON notifications FOR SELECT TO legarec_definer USING (kind::text = 'CONTACT_EMAIL_FAILED');

-- Written by the route of the form, read then removed by the worker once sent (a few seconds); 30 days at most.
CREATE TABLE contact_messages (
  id uuid PRIMARY KEY,
  profile text NOT NULL CHECK (profile IN ('CREDITOR', 'DEBTOR')),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  company text CHECK (char_length(company) BETWEEN 1 AND 200),
  email text NOT NULL CHECK (char_length(email) BETWEEN 3 AND 254),
  phone text CHECK (char_length(phone) BETWEEN 1 AND 30),
  amount_cents bigint CHECK (amount_cents > 0),
  claim_age text CHECK (claim_age ~ '^[A-Z0-9_]{1,40}$'),
  debtor_kind text CHECK (debtor_kind ~ '^[A-Z0-9_]{1,40}$'),
  reason text CHECK (reason ~ '^[A-Z0-9_]{1,40}$'),
  reference text CHECK (char_length(reference) BETWEEN 1 AND 80),
  message text NOT NULL CHECK (char_length(message) BETWEEN 1 AND 5000),
  received_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (CASE profile
    WHEN 'CREDITOR' THEN amount_cents IS NOT NULL AND claim_age IS NOT NULL AND debtor_kind IS NOT NULL AND reason IS NULL AND reference IS NULL
    ELSE amount_cents IS NULL AND claim_age IS NULL AND debtor_kind IS NULL AND reason IS NOT NULL AND reference IS NOT NULL
  END)
);
CALL app.secure('contact_messages');
CREATE POLICY worker_all ON contact_messages TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, profile, name, company, email, phone, amount_cents, claim_age, debtor_kind, reason, reference, message, received_at), DELETE ON contact_messages TO legarec_worker;
CREATE POLICY retention_read ON contact_messages FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON contact_messages FOR DELETE TO legarec_retention USING (received_at < now() - interval '30 days');
GRANT SELECT (id, received_at), DELETE ON contact_messages TO legarec_retention;
CREATE POLICY definer_add ON contact_messages FOR INSERT TO legarec_definer WITH CHECK (true);
GRANT INSERT (id, profile, name, company, email, phone, amount_cents, claim_age, debtor_kind, reason, reference, message) ON contact_messages TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What the site shows: the keys the law makes public, the telephone, and those of « Site vitrine ». Never the address the
-- form writes to, the bank account, nor anything else of the settings.
CREATE FUNCTION app.website() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(split_part(s.key, '.', 3), left(s.value #>> '{}', 400)), '{}'::jsonb)
  FROM public.settings s
  WHERE s.key IN (
    'firm.cabinet.name', 'firm.cabinet.phone', 'firm.cabinet.address', 'firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.legalForm',
    'firm.cabinet.rcs', 'firm.cabinet.publisher', 'firm.cabinet.host', 'firm.cabinet.hostAddress', 'firm.cabinet.hostPhone',
    'technical.site.email', 'technical.site.insurance', 'technical.site.mediator', 'technical.site.retention', 'technical.site.form'
  ) AND jsonb_typeof(s.value) IN ('string', 'boolean')
$$;

-- A message of the form, and the task that sends it, once for each identifier. False when the form is out of service.
CREATE FUNCTION app.receive_contact(
  message_id uuid, profile text, name text, company text, email text, phone text, amount_cents bigint, claim_age text, debtor_kind text,
  reason text, reference text, message text
) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  task constant uuid := app.uuid_v7();
BEGIN
  IF current_setting('role') <> 'legarec_public' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.settings s WHERE s.key = 'technical.site.form' AND s.value = 'false'::jsonb) THEN
    RETURN false;
  END IF;
  INSERT INTO public.task_keys (owner, name, key, task_id) VALUES ('anonymous', 'contact-message', 'contact:' || message_id, task) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    RETURN true;
  END IF;
  INSERT INTO public.contact_messages (id, profile, name, company, email, phone, amount_cents, claim_age, debtor_kind, reason, reference, message)
  VALUES (message_id, profile, name, company, email, phone, amount_cents, claim_age, debtor_kind, reason, reference, message);
  INSERT INTO public.outbox (id, queue, name, payload, actor_kind)
  VALUES (task, 'email', 'contact-message', jsonb_build_object('message', message_id), 'ANONYMOUS');
  RETURN true;
END
$$;

-- As before (migration 20261213100000_email_checks), with the messages of the site.
CREATE OR REPLACE FUNCTION app.operations_alert(wanted text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted IS NULL
    OR wanted NOT IN ('FILES_SWEEP', 'ANTIVIRUS_DOWN', 'ACCOUNT_EMAIL_FAILED', 'EMAIL_CHECKS_EXHAUSTED', 'CONTACT_EMAIL_FAILED') THEN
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

REVOKE ALL ON FUNCTION app.website(), app.receive_contact(uuid, text, text, text, text, text, bigint, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.website(), app.receive_contact(uuid, text, text, text, text, text, bigint, text, text, text, text, text) TO legarec_public;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
