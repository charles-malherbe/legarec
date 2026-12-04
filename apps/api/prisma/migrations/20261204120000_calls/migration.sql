-- The calls of the team (lot T). 3CX places and receives them; the application keeps a line for each call made from a
-- case or received from a known number, and the sheet a colleague fills in afterwards (8 qualifications, codes of
-- TCX_CODES). A line never holds a recording: recordings come with the bucket `legarec-enregistrements`.

CREATE TYPE call_direction AS ENUM ('OUTBOUND', 'INBOUND');
CREATE TYPE call_outcome AS ENUM ('PROMISE_TO_PAY', 'PAYMENT_PLAN', 'CALLBACK', 'DISPUTE', 'ALREADY_PAID', 'ABSENT', 'NO_ANSWER', 'WRONG_NUMBER');

CREATE TABLE calls (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  direction call_direction NOT NULL,
  -- Who placed it, or answered it; an incoming call nobody has taken yet has nobody.
  taken_by uuid DEFAULT app.user_id() REFERENCES users (id),
  on_behalf_of_id uuid DEFAULT app.on_behalf_of() REFERENCES users (id),
  -- The extension an incoming call rang on, and the number it came from (digits only).
  extension text CHECK (extension ~ '^[0-9]{2,6}$'),
  phone text CHECK (phone ~ '^\+?[0-9]{3,20}$'),
  tcx_call_id text UNIQUE CHECK (tcx_call_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  started_at timestamptz(3) NOT NULL DEFAULT now(),
  answered_at timestamptz(3),
  ended_at timestamptz(3),
  -- The window of an incoming call was shown, then answered or declined.
  seen_at timestamptz(3),
  recording_announced boolean NOT NULL DEFAULT false,
  -- The sheet of the call: written by whoever took it, taken back while the toast lasts.
  outcome call_outcome,
  tcx_code text CHECK (tcx_code IN ('PROMESSE', 'ECHEANCIER', 'RAPPEL', 'LITIGE', 'DEJA_PAYE', 'ABSENT', 'NON_REPONSE', 'FAUX_NUMERO')),
  interlocutor text CHECK (length(interlocutor) <= 120),
  notes text CHECK (length(notes) <= 5000),
  promise_cents bigint CHECK (promise_cents > 0),
  promise_on date,
  promise_method text CHECK (promise_method IN ('TRANSFER', 'CHEQUE')),
  plan_months integer CHECK (plan_months BETWEEN 1 AND 60),
  recall text CHECK (recall IN ('1h', 'tomorrow', 'friday', 'custom')),
  -- The callback planned by the sheet, removed with it. No key: the agenda may remove it first.
  recall_reminder_id uuid,
  qualified_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CHECK (direction = 'INBOUND' OR taken_by IS NOT NULL),
  CHECK (direction = 'INBOUND' OR (extension IS NULL AND seen_at IS NULL)),
  CHECK ((outcome IS NULL) = (qualified_at IS NULL) AND (outcome IS NULL) = (tcx_code IS NULL)),
  CHECK (outcome = 'PROMISE_TO_PAY' OR (promise_cents IS NULL AND promise_on IS NULL AND promise_method IS NULL)),
  CHECK (outcome = 'PAYMENT_PLAN' OR plan_months IS NULL),
  CHECK (outcome = 'CALLBACK' OR (recall IS NULL AND recall_reminder_id IS NULL))
);
CREATE INDEX calls_case ON calls (case_id, started_at);
CREATE INDEX calls_taken_by ON calls (taken_by, started_at);
CREATE INDEX calls_ringing ON calls (extension, started_at) WHERE direction = 'INBOUND' AND seen_at IS NULL;

-- Read by whoever reads the case; started and qualified by whoever acts on it, on their own calls only. Nothing is
-- removed: a call is the trace of a contact, and counts in the caps.
CALL app.secure_case_table('calls');
DROP POLICY staff_delete ON calls;
CREATE POLICY own_call_add ON calls AS RESTRICTIVE FOR INSERT TO legarec_staff
  WITH CHECK (direction = 'OUTBOUND' AND taken_by = app.user_id());
CREATE POLICY own_call_change ON calls AS RESTRICTIVE FOR UPDATE TO legarec_staff
  USING (taken_by = app.user_id()) WITH CHECK (taken_by = app.user_id());
CREATE POLICY case_not_forgotten_add ON calls AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON calls AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (id, case_id, creditor_id, direction, taken_by, on_behalf_of_id, extension, phone, started_at, answered_at, ended_at, seen_at,
  recording_announced, outcome, tcx_code, interlocutor, notes, promise_cents, promise_on, promise_method, plan_months, recall,
  recall_reminder_id, qualified_at, created_at),
  INSERT (case_id, creditor_id, direction, ended_at, recording_announced),
  UPDATE (ended_at, recording_announced, outcome, tcx_code, interlocutor, notes, promise_cents, promise_on, promise_method, plan_months,
    recall, recall_reminder_id, qualified_at) ON calls TO legarec_staff;
-- The worker tells 3CX that a call ended, and its code: it reads the line, never the sheet.
GRANT SELECT (id, case_id, creditor_id, direction, taken_by, tcx_call_id, ended_at, outcome, tcx_code) ON calls TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, case_id, creditor_id, direction, taken_by, extension, tcx_call_id, started_at, answered_at, seen_at), INSERT (case_id, creditor_id, direction,
  taken_by, extension, phone, tcx_call_id), UPDATE (answered_at, seen_at, taken_by) ON calls TO legarec_definer;
CREATE POLICY definer_read ON calls FOR SELECT TO legarec_definer USING (true);
CREATE POLICY definer_add ON calls FOR INSERT TO legarec_definer WITH CHECK (direction = 'INBOUND');
CREATE POLICY definer_change ON calls FOR UPDATE TO legarec_definer USING (direction = 'INBOUND') WITH CHECK (direction = 'INBOUND');
GRANT SELECT (extension) ON users TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- The caps count every call to the debtor, whatever the creditor (`.claude/rules/api.md`): cases another reads included.
-- Of the cases asked, those the caller reads whose debtor has had `cap` calls or more between the two days. Only
-- identifiers the caller already reads leave.
CREATE FUNCTION app.calls_over_cap(targets uuid[], from_day date, to_day date, cap integer) RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY
    SELECT t.id FROM public.cases t
    WHERE t.id = ANY (targets) AND app.can_read_case(t.officer_id)
      AND (SELECT count(*) FROM public.calls l JOIN public.cases c ON c.id = l.case_id
        WHERE c.debtor_id = t.debtor_id AND l.direction = 'OUTBOUND'
          AND (l.started_at AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day) >= cap;
END
$$;
-- A call that rings on an extension, from a number known in a case not closed: one line, on the case of whoever holds the
-- extension if one is theirs, else on the most recent one. For the worker alone, which reads 3CX. Nothing when the
-- number is unknown, or when the call is already known.
CREATE FUNCTION app.record_incoming_call(caller text, rung text, reference text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  holder uuid;
  found_case uuid;
  found_creditor uuid;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF caller !~ '^[0-9]{3,20}$' OR rung !~ '^[0-9]{2,6}$' OR reference !~ '^[A-Za-z0-9_-]{1,100}$' THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM public.calls WHERE tcx_call_id = reference) THEN
    RETURN NULL;
  END IF;
  SELECT u.id INTO holder FROM public.users u WHERE u.extension = rung AND u.status = 'ACTIVE' LIMIT 1;
  SELECT c.id, c.creditor_id INTO found_case, found_creditor
  FROM public.case_contacts k JOIN public.cases c ON c.id = k.case_id
  WHERE k.kind = 'PHONE' AND k.status <> 'INVALID' AND k.value_normalized = caller AND c.closed_on IS NULL AND c.anonymized_at IS NULL
  ORDER BY (c.officer_id IS NOT DISTINCT FROM holder) DESC, k.created_at DESC LIMIT 1;
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.calls (case_id, creditor_id, direction, taken_by, extension, phone, tcx_call_id)
  VALUES (found_case, found_creditor, 'INBOUND', NULL, rung, caller, reference) RETURNING id INTO made;
  RETURN made;
END
$$;
-- The window of an incoming call, answered or declined by whoever holds the extension it rang on: the last one of the
-- two minutes before. Answered, the call is theirs. True when there was one.
CREATE FUNCTION app.take_incoming_call(answered boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  mine text;
  ringing uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT u.extension INTO mine FROM public.users u WHERE u.id = app.user_id();
  IF mine IS NULL THEN
    RETURN false;
  END IF;
  SELECT l.id INTO ringing FROM public.calls l
  WHERE l.direction = 'INBOUND' AND l.extension = mine AND l.seen_at IS NULL AND l.started_at > now() - interval '2 minutes'
  ORDER BY l.started_at DESC LIMIT 1 FOR UPDATE;
  IF ringing IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.calls SET seen_at = now(),
    answered_at = CASE WHEN answered THEN now() END,
    taken_by = CASE WHEN answered THEN app.user_id() END
  WHERE id = ringing;
  RETURN true;
END
$$;
-- Whether 3CX can be reached: its two keys are in the vault. Yes or no, nothing of the keys.
CREATE FUNCTION app.telephony_ready() RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT count(DISTINCT s.name) FROM public.vault_secrets s
    WHERE s.name::text IN ('TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET') AND s.status = 'VALID' AND s.value_cipher IS NOT NULL) = 2;
END
$$;
-- A key of 3CX, for the worker alone, when it is valid.
CREATE FUNCTION app.telephony_key(wanted text, OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted NOT IN ('TCX_API_CLIENT_ID', 'TCX_API_CLIENT_SECRET') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = wanted AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;
GRANT EXECUTE ON FUNCTION app.calls_over_cap(uuid[], date, date, integer), app.take_incoming_call(boolean), app.telephony_ready() TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.record_incoming_call(text, text, text), app.telephony_key(text) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Retention: a call goes with what its case holds about the debtor. A new version of app.forget_case(), still owned by
-- legarec_forgetter, with its rights on the table.
CREATE POLICY forgetter_all ON calls TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON calls TO legarec_forgetter;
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
  -- What left for the debtor (lot Q), before the coordinates it points at: whom it reached goes.
  DELETE FROM public.sendings WHERE case_id = target;
  -- The calls (lot T): who answered, what was said and promised go with the case.
  DELETE FROM public.calls WHERE case_id = target;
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
