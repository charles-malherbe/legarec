-- « Demandes » (07/12/2026, question 261): what the firm asks the creditor from a case (a missing attachment, an agreement on
-- a plan, another question) waits in the tab « Demandes » of the creditor's space, instead of an e-mail of the colleague.
-- The creditor answers there, with a text and its files; nothing else is written there: the space still has no messaging
-- (question 162). An e-mail by Resend only says that a request waits, never what it says.

CREATE TYPE creditor_request_topic AS ENUM ('MISSING_ATTACHMENT', 'PLAN_AGREEMENT', 'OTHER');
CREATE TYPE creditor_request_state AS ENUM ('OPEN', 'ANSWERED', 'CANCELLED');

CREATE TABLE creditor_requests (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  topic creditor_request_topic NOT NULL,
  text text NOT NULL CHECK (length(btrim(text)) BETWEEN 1 AND 5000),
  author_id uuid NOT NULL REFERENCES users (id),
  state creditor_request_state NOT NULL DEFAULT 'OPEN',
  answer text CHECK (length(btrim(answer)) BETWEEN 1 AND 5000),
  answered_by uuid REFERENCES users (id),
  answered_at timestamptz(3),
  cancelled_by uuid REFERENCES users (id),
  cancelled_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  UNIQUE (id, case_id),
  -- An answer is whole, and only that of an answered request; a request cancelled says by whom and when, nothing else does.
  CONSTRAINT creditor_requests_answer CHECK (CASE WHEN state = 'ANSWERED' THEN answer IS NOT NULL AND answered_by IS NOT NULL AND answered_at IS NOT NULL
    ELSE answer IS NULL AND answered_by IS NULL AND answered_at IS NULL END),
  CONSTRAINT creditor_requests_cancel CHECK (CASE WHEN state = 'CANCELLED' THEN cancelled_by IS NOT NULL AND cancelled_at IS NOT NULL
    ELSE cancelled_by IS NULL AND cancelled_at IS NULL END)
);
CREATE INDEX creditor_requests_case ON creditor_requests (case_id, created_at DESC);
CREATE INDEX creditor_requests_creditor ON creditor_requests (creditor_id, created_at DESC);

-- The files of an answer: documents of the case once answered, analysed by ClamAV as any file of the creditor.
CREATE TABLE creditor_request_attachments (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  request_id uuid NOT NULL,
  document_id uuid NOT NULL UNIQUE,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (request_id, case_id) REFERENCES creditor_requests (id, case_id),
  FOREIGN KEY (document_id, case_id) REFERENCES documents (id, case_id)
);
CREATE INDEX creditor_request_attachments_request ON creditor_request_attachments (request_id);

-- The answer is told to the colleague of the case, or to the collection manager for a case without one.
ALTER TYPE notification_kind ADD VALUE 'CREDITOR_ANSWERED';
-- Whatever other kinds the constraint already lists, one more about a case.
DO $$
DECLARE
  current text;
BEGIN
  SELECT pg_get_constraintdef(c.oid) INTO current FROM pg_constraint c WHERE c.conrelid = 'public.notifications'::regclass AND c.conname = 'notifications_case';
  IF current IS NULL OR strpos(current, '''SENDING_FAILED''') = 0 THEN
    RAISE EXCEPTION 'notifications_case is not as expected';
  END IF;
  EXECUTE 'ALTER TABLE notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case '
    || replace(current, '''SENDING_FAILED''', '''SENDING_FAILED'', ''CREDITOR_ANSWERED''');
END
$$;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, INSERT, UPDATE (state, answer, answered_by, answered_at, cancelled_by, cancelled_at) ON creditor_requests TO legarec_definer;
GRANT SELECT, INSERT ON creditor_request_attachments TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- « Demander au créancier », confirmed by a colleague who acts on the case. `expected`: the number of accounts of the
-- creditor the confirmation named. `outcome`: ASKED, CASE_CLOSED, NO_CREDITOR_ACCOUNT (nobody could read it), CHANGED
-- (another number of accounts since). `recipients`: the active accounts of the creditor's space, each told by e-mail.
CREATE FUNCTION app.ask_creditor(target uuid, wanted_topic creditor_request_topic, wanted_text text, expected integer,
  OUT outcome text, OUT asked uuid, OUT recipients uuid[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id, c.officer_id, c.closed_on, c.anonymized_at INTO about FROM public.cases c WHERE c.id = target;
  IF NOT FOUND OR NOT app.can_act_on_case(about.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF about.closed_on IS NOT NULL OR about.anonymized_at IS NOT NULL THEN
    outcome := 'CASE_CLOSED';
    RETURN;
  END IF;
  SELECT coalesce(array_agg(u.id ORDER BY u.id), '{}') INTO recipients
  FROM public.users u JOIN public.creditors k ON k.id = u.creditor_id
  WHERE u.creditor_id = about.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE' AND k.portal_enabled;
  IF cardinality(recipients) = 0 THEN
    outcome := 'NO_CREDITOR_ACCOUNT';
    recipients := NULL;
    RETURN;
  END IF;
  IF cardinality(recipients) IS DISTINCT FROM expected THEN
    outcome := 'CHANGED';
    recipients := NULL;
    RETURN;
  END IF;
  INSERT INTO public.creditor_requests (case_id, creditor_id, topic, text, author_id)
  VALUES (about.id, about.creditor_id, wanted_topic, btrim(wanted_text), app.user_id())
  RETURNING id INTO asked;
  outcome := 'ASKED';
END
$$;

-- « Annuler la demande » of an open request, and the « Annuler » of the toast that follows (`cancelled` false: open again).
-- DONE, CHANGED (answered meanwhile, or already so), CASE_CLOSED (opened again on a case closed since).
CREATE FUNCTION app.cancel_creditor_request(target uuid, cancelled boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  request record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR cancelled IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT r.id, r.state, c.officer_id, c.closed_on, c.anonymized_at INTO request
  FROM public.creditor_requests r JOIN public.cases c ON c.id = r.case_id
  WHERE r.id = target
  FOR UPDATE OF r;
  IF NOT FOUND OR NOT app.can_act_on_case(request.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF request.anonymized_at IS NOT NULL OR (NOT cancelled AND request.closed_on IS NOT NULL) THEN
    RETURN 'CASE_CLOSED';
  END IF;
  IF request.state IS DISTINCT FROM (CASE WHEN cancelled THEN 'OPEN' ELSE 'CANCELLED' END)::creditor_request_state THEN
    RETURN 'CHANGED';
  END IF;
  UPDATE public.creditor_requests r
  SET state = (CASE WHEN cancelled THEN 'CANCELLED' ELSE 'OPEN' END)::creditor_request_state,
    cancelled_by = CASE WHEN cancelled THEN app.user_id() END, cancelled_at = CASE WHEN cancelled THEN now() END
  WHERE r.id = target;
  RETURN 'DONE';
END
$$;

-- The answer of the creditor of the session to one of its open requests, with its own files waiting (sent by
-- `app.creditor_upload`, at most ten). ANSWERED, CASE_CLOSED, CHANGED (answered, or cancelled, meanwhile), FILES.
-- A request cancelled is not found, as one of another creditor.
CREATE FUNCTION app.answer_creditor_request(target uuid, wanted_text text, files uuid[]) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  holder uuid := app.partner_creditor();
  given uuid[] := coalesce(files, '{}');
  request record;
  told uuid;
  taken integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'CREDITOR' OR holder IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT r.id, r.case_id, r.creditor_id, r.state, c.officer_id, c.closed_on, c.anonymized_at INTO request
  FROM public.creditor_requests r JOIN public.cases c ON c.id = r.case_id
  WHERE r.id = target AND r.creditor_id = holder AND r.state <> 'CANCELLED'
  FOR UPDATE OF r;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF request.closed_on IS NOT NULL OR request.anonymized_at IS NOT NULL THEN
    RETURN 'CASE_CLOSED';
  END IF;
  IF request.state <> 'OPEN' THEN
    RETURN 'CHANGED';
  END IF;
  -- Its own files, waiting, each once, and not given with a deposit that waits.
  IF cardinality(given) > 10
    OR (SELECT count(DISTINCT d.id) FROM public.documents d WHERE d.id = ANY (given) AND d.uploaded_by_creditor = holder AND d.case_id IS NULL
      AND d.purged_at IS NULL) <> cardinality(given)
    OR EXISTS (SELECT 1 FROM public.claim_deposits k WHERE k.creditor_id = holder AND k.status = 'PENDING' AND k.files && given) THEN
    RETURN 'FILES';
  END IF;
  UPDATE public.documents d SET case_id = request.case_id, creditor_id = request.creditor_id
  WHERE d.id = ANY (given) AND d.case_id IS NULL AND d.uploaded_by_creditor = holder;
  GET DIAGNOSTICS taken = ROW_COUNT;
  IF taken <> cardinality(given) THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.creditor_request_attachments (case_id, creditor_id, request_id, document_id)
  SELECT request.case_id, request.creditor_id, target, f.id FROM unnest(given) AS f(id);
  UPDATE public.creditor_requests r SET state = 'ANSWERED', answer = btrim(wanted_text), answered_by = app.user_id(), answered_at = now()
  WHERE r.id = target;
  told := coalesce(
    (SELECT u.id FROM public.users u WHERE u.id = request.officer_id AND u.status = 'ACTIVE'),
    (SELECT u.id FROM public.users u WHERE u.role = 'COLLECTION_MANAGER' AND u.status = 'ACTIVE' ORDER BY u.id LIMIT 1)
  );
  IF told IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
    VALUES (told, 'CREDITOR_ANSWERED'::text::public.notification_kind, app.user_id(), told, request.case_id, request.creditor_id, 1);
  END IF;
  RETURN 'ANSWERED';
END
$$;
REVOKE ALL ON FUNCTION app.ask_creditor(uuid, creditor_request_topic, text, integer), app.cancel_creditor_request(uuid, boolean),
  app.answer_creditor_request(uuid, text, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.ask_creditor(uuid, creditor_request_topic, text, integer), app.cancel_creditor_request(uuid, boolean) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.answer_creditor_request(uuid, text, uuid[]) TO legarec_partner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The team reads the requests of the cases it reads; the creditor, its own, but those cancelled. Only the functions above
-- write.
CALL app.secure_case_table('creditor_requests', ARRAY['partner']);
CREATE POLICY definer_all ON creditor_requests TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY partner_not_cancelled ON creditor_requests AS RESTRICTIVE FOR SELECT TO legarec_partner USING (state <> 'CANCELLED');
GRANT SELECT (id, case_id, creditor_id, topic, text, author_id, state, answer, answered_by, answered_at, cancelled_by, cancelled_at, created_at)
  ON creditor_requests TO legarec_staff;
GRANT SELECT (id, case_id, creditor_id, topic, text, state, answer, answered_at, created_at) ON creditor_requests TO legarec_partner;

CALL app.secure_case_table('creditor_request_attachments', ARRAY['partner']);
CREATE POLICY definer_all ON creditor_request_attachments TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT (id, case_id, creditor_id, request_id, document_id) ON creditor_request_attachments TO legarec_staff, legarec_partner;

-- Nothing added to an anonymized case nor changed in it, whatever the role.
CREATE POLICY case_not_forgotten_add ON creditor_requests AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON creditor_requests AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_add ON creditor_request_attachments AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON creditor_request_attachments AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor,
  legarec_worker USING (app.case_writable(case_id));

-- Retention: kept as long as the case, then gone with what it holds of the debtor (the texts may name them). A trigger
-- rather than a new version of app.forget_case(): the forgetter's rights on these tables, nothing more. The files stay
-- documents of the case, purged with the others.
CREATE FUNCTION app.forget_creditor_requests() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.creditor_request_attachments WHERE case_id = NEW.id;
  DELETE FROM public.creditor_requests WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_creditor_requests AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_creditor_requests();
CREATE POLICY forgetter_all ON creditor_requests TO legarec_forgetter USING (true) WITH CHECK (true);
CREATE POLICY forgetter_all ON creditor_request_attachments TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON creditor_requests, creditor_request_attachments TO legarec_forgetter;
