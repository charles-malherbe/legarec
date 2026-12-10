-- The calls, after the answers of 07/12/2026 (questions 383, 361 and 362).
--
-- Question 383: no recording is copied as long as the bucket `legarec-enregistrements` is not there. It is named in
-- Paramètres techniques › Stockage des fichiers (`technical.stockage.recordings-bucket`, read by `app.service_settings()`),
-- and opened with its own two keys typed in Secrets et clés (decision of 26/11/2026: one key per bucket). Without both, the
-- recording stays at 3CX. Only the team (to listen) and the worker (to copy, to purge) read these keys: never a creditor
-- nor a debtor.
--
-- Question 361: the transcription of a call summarized is kept 6 months, as the recording: encrypted by the API with a key
-- of the vault bound to its row, erased by the purge of the night, and at once with a case forgotten (`app.forget_case`).
--
-- Question 362: the summary of a call is asked by « Résumer », never at the hang-up: the call says when it was asked.

ALTER TYPE secret_name ADD VALUE 'S3_RECORDINGS_ACCESS_KEY' AFTER 'S3_SECRET_KEY';
ALTER TYPE secret_name ADD VALUE 'S3_RECORDINGS_SECRET_KEY' AFTER 'S3_RECORDINGS_ACCESS_KEY';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Someone who is no longer recognised is refused, not answered « no key »: the recording would be said not copied for that.
-- Compared as text: the two names are new in this transaction.
CREATE FUNCTION app.recording_keys() RETURNS TABLE (name text, id uuid, value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.name::text, s.id, s.value_cipher FROM public.vault_secrets s
    WHERE s.name::text IN ('S3_RECORDINGS_ACCESS_KEY', 'S3_RECORDINGS_SECRET_KEY') AND s.kind = 'SERVICE' AND s.status = 'VALID'
      AND s.value_cipher IS NOT NULL;
END
$$;
REVOKE ALL ON FUNCTION app.recording_keys() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.recording_keys() TO legarec_staff, legarec_worker;

-- As before (migration 20261208120000_service_settings), with the bucket of the recordings.
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region', 'technical.stockage.recordings-bucket');
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Question 362: when « Résumer » was pressed for this call; the screen waits for the proposal 5 minutes from then.
ALTER TABLE calls ADD COLUMN summary_asked_at timestamptz(3);
GRANT SELECT (summary_asked_at), UPDATE (summary_asked_at) ON calls TO legarec_staff;

-- Question 361: the transcriptions of the calls summarized.
CREATE TABLE call_transcripts (
  -- Drawn by the worker before the text is encrypted: the cipher is bound to this row, copied to another it no longer opens.
  id uuid PRIMARY KEY,
  call_id uuid NOT NULL UNIQUE REFERENCES calls (id),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  -- The text, encrypted: at most 100 000 characters (a recording of 25 MB says far less), and the header of the cipher.
  text_cipher bytea NOT NULL CHECK (octet_length(text_cipher) BETWEEN 1 AND 400100),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  -- Written here, never passed: 6 months, as the recordings (decisions of 24/11 and 25/11/2026, question 77).
  expires_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Europe/Paris')::date + interval '6 months')::date,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX call_transcripts_case ON call_transcripts (case_id, created_at);
CREATE INDEX call_transcripts_expires ON call_transcripts (expires_on);

-- Written by the worker alone, never changed; the team knows that one is kept, never its text.
CALL app.secure_case_table('call_transcripts');
DROP POLICY staff_insert ON call_transcripts;
DROP POLICY staff_update ON call_transcripts;
DROP POLICY staff_delete ON call_transcripts;
CREATE POLICY case_not_forgotten_add ON call_transcripts AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON call_transcripts AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (id, call_id, case_id, creditor_id, created_at, expires_on) ON call_transcripts TO legarec_staff;
GRANT SELECT (id, call_id), INSERT (id, call_id, case_id, creditor_id, text_cipher) ON call_transcripts TO legarec_worker;
-- The purge of the night, once its day has come.
CREATE POLICY retention_read ON call_transcripts FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON call_transcripts FOR DELETE TO legarec_retention
  USING (expires_on <= (now() AT TIME ZONE 'Europe/Paris')::date);
GRANT SELECT (expires_on), DELETE ON call_transcripts TO legarec_retention;

-- Retention: a case forgotten (5 years after its close, or an erasure asked) loses the transcriptions of its calls, before
-- the calls. A new version of app.forget_case() (migration 20261208100000_call_recordings), still owned by legarec_forgetter.
CREATE POLICY forgetter_all ON call_transcripts TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON call_transcripts TO legarec_forgetter;
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_case(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  debtor_name text;
  given_name text;
  contact text;
BEGIN
  DELETE FROM public.case_contact_events WHERE case_id = target;
  -- The history stays without names (question 169): what was typed goes, a title that names the debtor or the person to
  -- reach is replaced, who of the team acted stays (question 132).
  SELECT nullif(btrim(d.name), ''), nullif(btrim(c.deposited_name), ''), nullif(btrim(c.contact_name), '') INTO debtor_name, given_name, contact
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id WHERE c.id = target;
  -- Names compared without accents, signs nor legal forms (« SARL Dupont » finds « Dupont »).
  UPDATE public.case_events e SET detail = NULL,
    title = CASE WHEN EXISTS (SELECT 1 FROM unnest(ARRAY[debtor_name, given_name, contact]) AS n(value)
        WHERE length(app.plain_name(n.value)) >= 3 AND strpos(app.plain_name(e.title), app.plain_name(n.value)) > 0) THEN 'Événement du dossier' ELSE e.title END
  WHERE e.case_id = target;
  -- The original of a letter that carried the code (question 118), before the copy it belongs to.
  DELETE FROM public.sealed_letters WHERE case_id = target;
  -- What left for the debtor (lot Q), before the coordinates it points at: whom it reached goes.
  DELETE FROM public.sendings WHERE case_id = target;
  -- The recordings of its calls (question 245): no longer tied to a call, and due at once; their files go with the next
  -- purge (step `call-recordings`).
  UPDATE public.call_recordings SET call_id = NULL, expires_on = least(expires_on, (now() AT TIME ZONE 'Europe/Paris')::date)
  WHERE case_id = target;
  -- The transcriptions of its calls (question 361), before the calls they belong to.
  DELETE FROM public.call_transcripts WHERE case_id = target;
  -- The calls (lot T): who answered, what was said and promised go with the case.
  DELETE FROM public.calls WHERE case_id = target;
  -- The collective procedures of the debtor seen by the case, and why a suspension was lifted (watch of the BODACC).
  DELETE FROM public.case_insolvencies WHERE case_id = target;
  DELETE FROM public.case_contacts WHERE case_id = target;
  DELETE FROM public.portal_message_attachments WHERE case_id = target;
  DELETE FROM public.portal_messages WHERE case_id = target;
  DELETE FROM public.planned_reminders WHERE case_id = target;
  DELETE FROM public.debtor_links WHERE case_id = target;
  DELETE FROM public.ai_suggestions WHERE case_id = target;
  DELETE FROM public.litigation_files WHERE case_id = target;
  -- The plans and the payments stay; who accepted from where, why the firm decided, why a cheque bounced, go.
  UPDATE public.payment_plans SET accepted_ip = NULL WHERE case_id = target AND accepted_ip IS NOT NULL;
  UPDATE public.plan_approvals SET reason = NULL WHERE case_id = target AND reason IS NOT NULL;
  UPDATE public.payments SET bounce_reason = NULL WHERE case_id = target AND bounce_reason IS NOT NULL;
  -- The attachments, but the pieces of accounting (receipts, signed plans): their files go with the next purge.
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now(), visible_to_debtor = false,
    shared_with_creditor_at = NULL, shared_by = NULL
  WHERE d.case_id = target AND d.purged_at IS NULL AND d.retention_class = 'CASE'
    AND NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.document_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_plans p WHERE p.document_id = d.id);
  UPDATE public.cases c SET debtor_siret = NULL, debtor_address = NULL, debtor_postal_code = NULL, debtor_city = NULL, contact_name = NULL,
    contact_title = NULL, external_reference = NULL, deposited_name = NULL, anonymized_at = now()
  WHERE c.id = target;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
