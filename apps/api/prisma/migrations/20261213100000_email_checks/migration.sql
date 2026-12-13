-- The e-mail addresses of the debtors checked by Hunter.io (Email Verifier; request of the user, 13/12/2026: « Passer les
-- adresses mail à l'API Hunter.io (Email Verifier) pour savoir si fonctionnelle »). Until now a wrong address was only found
-- when a reminder bounced. The worker sends the address alone, never a name nor a debt, and writes what Hunter.io said of it
-- on the coordinate; an address Hunter.io calls invalid is set aside like one that bounced (question 224), until a colleague
-- puts it back. Paramètres techniques › Vérification des e-mails: the mode, the verifications of a month, and whether the
-- new addresses are checked; the key in Secrets et clés (HUNTER_API_KEY).

-- ---------------------------------------------------------------- The key
-- A value of the type once this migration is over: below, only the text of its name is compared.
ALTER TYPE secret_name ADD VALUE 'HUNTER_API_KEY' AFTER 'IA_API_KEY';

-- ---------------------------------------------------------------- What Hunter.io said of an address
-- VALID: it exists. INVALID: it does not. DISPOSABLE: a throwaway mailbox. RISKY: nothing confirms it, the server accepting
-- any address (accept_all) or being a webmail Hunter.io does not look into. UNKNOWN: Hunter.io could not tell, or may not
-- (an address whose owner asked it to be left alone).
CREATE TYPE email_check AS ENUM ('VALID', 'INVALID', 'RISKY', 'DISPOSABLE', 'UNKNOWN');
ALTER TABLE case_contacts
  ADD COLUMN email_check email_check,
  ADD COLUMN email_checked_at timestamptz(3),
  ADD COLUMN email_check_score integer CHECK (email_check_score BETWEEN 0 AND 100),
  ADD CONSTRAINT case_contacts_email_check CHECK (
    (email_check IS NULL) = (email_checked_at IS NULL) AND (email_check IS NULL OR kind = 'EMAIL') AND (email_check_score IS NULL OR email_check IS NOT NULL));
-- Read by the team on the case; written by the worker alone, which finds the new addresses by their day.
GRANT SELECT (email_check, email_checked_at, email_check_score) ON case_contacts TO legarec_staff;
GRANT SELECT (created_at, email_check, email_checked_at, email_check_score), UPDATE (email_check, email_checked_at, email_check_score)
  ON case_contacts TO legarec_worker;

-- ---------------------------------------------------------------- The verifications of each month
-- One row a month (Paris): the verdicts Hunter.io gave, and when it said that the credits of the month were spent (HTTP 429):
-- nothing more is asked of it until the next month. Neither an address nor a case: a number. Read by the team, which is
-- told when no verification is left; written by the worker.
CREATE TABLE email_check_months (
  month date PRIMARY KEY CHECK (extract(day FROM month) = 1),
  used integer NOT NULL DEFAULT 0 CHECK (used >= 0),
  exhausted_at timestamptz(3)
);
CALL app.secure('email_check_months');
CREATE POLICY worker_all ON email_check_months TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (month, used, exhausted_at), INSERT (month, used, exhausted_at), UPDATE (used, exhausted_at) ON email_check_months TO legarec_worker;
CREATE POLICY staff_read ON email_check_months FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
GRANT SELECT (month, used, exhausted_at) ON email_check_months TO legarec_staff;

-- ---------------------------------------------------------------- Their queue
-- A verification may take seconds at Hunter.io: its own queue, that never holds back the others.
ALTER TABLE outbox DROP CONSTRAINT outbox_queue_check,
  ADD CONSTRAINT outbox_queue_check CHECK (queue IN ('email', 'staff-email', 'sms', 'letter', 'pdf', 'imap', 'reminders', 'maintenance', 'documents', 'ai', 'checks'));
-- The worker queues an address once: it looks for a task of the same coordinate first.
CREATE INDEX outbox_email_check ON outbox ((payload ->> 'contact')) WHERE queue = 'checks';

-- ---------------------------------------------------------------- What is told
-- An address set aside after a verification, told to the colleague in charge of the case; the credits of the month spent at
-- Hunter.io, told to the Developer (`app.operations_alert`).
ALTER TYPE notification_kind ADD VALUE 'EMAIL_CHECK_INVALID';
ALTER TYPE notification_kind ADD VALUE 'EMAIL_CHECKS_EXHAUSTED';
DO $$
DECLARE
  allowed text;
BEGIN
  SELECT string_agg(quote_literal(kinds.kind), ', ' ORDER BY kinds.kind) INTO allowed
  FROM (
    SELECT m.parts[1] AS kind
    FROM pg_constraint c CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z][A-Z_]*)''', 'g') AS m(parts)
    WHERE c.conrelid = 'public.notifications'::regclass AND c.conname = 'notifications_case'
    UNION
    SELECT 'EMAIL_CHECK_INVALID'
  ) kinds;
  EXECUTE 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case CHECK '
    || '(case_id IS NULL OR (creditor_id IS NOT NULL AND kind::text IN (' || allowed || ')))';
END
$$;
CREATE POLICY definer_read_email_checks ON notifications FOR SELECT TO legarec_definer USING (kind::text IN ('EMAIL_CHECK_INVALID', 'EMAIL_CHECKS_EXHAUSTED'));

-- ---------------------------------------------------------------- Rights the functions below need
GRANT SELECT (email_check) ON case_contacts TO legarec_definer;
GRANT SELECT (actor_id, what) ON case_contact_events TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261212010000_recordings_sftp), with the three settings of the verification of the e-mails.
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.telephonie.mode', 'technical.telephonie.archive-host', 'technical.telephonie.archive-port',
    'technical.telephonie.archive-user', 'technical.telephonie.archive-folder', 'technical.telephonie.archive-fingerprint',
    'technical.verification.mode', 'technical.verification.monthly', 'technical.verification.new',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;

-- The key of Hunter.io, for the worker that checks.
CREATE FUNCTION app.hunter_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'HUNTER_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;

-- Whether the key of Hunter.io is in the vault, for the team: « Production » without it checks nothing, and the screens say
-- so rather than offer a verification that would end without a call. Never the key itself.
CREATE FUNCTION app.hunter_ready() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN EXISTS (SELECT 1 FROM public.vault_secrets s WHERE s.name::text = 'HUNTER_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL);
END
$$;

-- The addresses « Vérifier les adresses existantes » would send, for the Director and the Developer: never checked, in
-- service, of a case still open. A number, never an address.
CREATE FUNCTION app.unchecked_emails() RETURNS integer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS NULL OR app.staff_role() NOT IN ('DIRECTOR', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT count(*)::integer FROM public.case_contacts k JOIN public.cases c ON c.id = k.case_id
    WHERE k.kind = 'EMAIL' AND k.status <> 'INVALID' AND k.email_check IS NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL);
END
$$;

-- An address Hunter.io calls invalid is set aside as a colleague would, as after a bounce (question 224): no reminder
-- leaves for it until someone puts it back. For the worker alone, once the verdict is written on the coordinate; never when
-- a colleague has said it is right (« vérifiée ») or has put it back after a check (« Utiliser quand même »): their word
-- stands. True when the coordinate has been marked.
CREATE FUNCTION app.invalidate_checked_contact(target uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about uuid;
  creditor uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT k.case_id, k.creditor_id INTO about, creditor FROM public.case_contacts k
  WHERE k.id = target AND k.kind = 'EMAIL' AND app.case_writable(k.case_id);
  IF about IS NULL THEN
    RETURN false;
  END IF;
  -- A colleague who is changing the coordinate goes first, as against a bounce.
  PERFORM 1 FROM public.case_contacts k WHERE k.id = target AND k.case_id = about FOR NO KEY UPDATE;
  UPDATE public.case_contacts k SET status = 'INVALID', is_primary = false, invalidated_at = now()
  WHERE k.id = target AND k.case_id = about AND k.status <> 'INVALID' AND k.email_check = 'INVALID'
    AND NOT EXISTS (SELECT 1 FROM public.case_contact_events e WHERE e.contact_id = k.id AND e.actor_id IS NOT NULL AND e.what IN ('VERIFIED', 'RESTORED'));
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.case_contact_events (case_id, creditor_id, contact_id, actor_id, actor_label, what)
  VALUES (about, creditor, target, NULL, app.actor_label(), 'INVALIDATED');
  RETURN true;
END
$$;

-- An address set aside after a verification, told to the officer of the case, or to the Responsable when the case has none
-- or its officer has left the firm, as a bounce is (app.tell_email_trouble): five cases an hour are named to a colleague,
-- then a single notice says that other addresses were set aside, until it is read. Nothing for a closed case.
CREATE FUNCTION app.tell_email_check(target uuid) RETURNS void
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
  SELECT k.case_id, k.creditor_id, c.officer_id INTO about, creditor, officer
  FROM public.case_contacts k JOIN public.cases c ON c.id = k.case_id
  WHERE k.id = target AND c.closed_on IS NULL AND app.case_writable(k.case_id);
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
  PERFORM pg_advisory_xact_lock(hashtextextended('email-check-notice:' || recipient::text, 0));
  IF (SELECT count(*) FROM public.notifications n WHERE n.user_id = recipient AND n.kind::text = 'EMAIL_CHECK_INVALID'
      AND n.case_id IS NOT NULL AND n.created_at > now() - interval '1 hour') < 5 THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
    VALUES (recipient, 'EMAIL_CHECK_INVALID'::text::public.notification_kind, recipient, recipient, about, creditor, 1);
  ELSIF NOT EXISTS (SELECT 1 FROM public.notifications n WHERE n.user_id = recipient AND n.kind::text = 'EMAIL_CHECK_INVALID'
      AND n.case_id IS NULL AND n.read_at IS NULL AND n.created_at > now() - interval '1 hour') THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id) VALUES (recipient, 'EMAIL_CHECK_INVALID'::text::public.notification_kind, recipient, recipient);
  END IF;
END
$$;

-- As before (migration 20261205171000_account_email_alert), with the credits of Hunter.io spent for the month.
CREATE OR REPLACE FUNCTION app.operations_alert(wanted text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted IS NULL OR wanted NOT IN ('FILES_SWEEP', 'ANTIVIRUS_DOWN', 'ACCOUNT_EMAIL_FAILED', 'EMAIL_CHECKS_EXHAUSTED') THEN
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

REVOKE EXECUTE ON FUNCTION app.hunter_key(), app.hunter_ready(), app.unchecked_emails(), app.invalidate_checked_contact(uuid), app.tell_email_check(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.hunter_key(), app.invalidate_checked_contact(uuid), app.tell_email_check(uuid) TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.hunter_ready(), app.unchecked_emails() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
