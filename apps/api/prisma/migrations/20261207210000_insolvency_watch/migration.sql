-- The watch of the BODACC (improvement 1, 07/12/2026). Every morning the worker downloads the notices of collective
-- procedures (safeguard, receivership, liquidation, plans, closures) published at the BODACC, through the open API of the
-- DILA, and compares their SIREN with those of the debtors here: the whole day is downloaded, nothing of a case leaves.
-- A notice that names a debtor with an open case is kept. While a notice is not lifted for a case, nothing asks its
-- debtor for a payment on it (no reminder, letter, SMS, payment link nor call), and the case says so; the manager, or the
-- Director on a case of their own, lifts the suspension with a reason.

-- ---------------------------------------------------------------- Lists of values
-- The kind of notice (« typeavis »): a notice, its correction, its cancellation.
CREATE TYPE insolvency_kind AS ENUM ('ANNOUNCEMENT', 'CORRECTION', 'CANCELLATION');
-- The family of the judgment (« jugement.famille »): opening, ruling, closure, extract, filing, appeal.
CREATE TYPE insolvency_family AS ENUM ('OPENING', 'RULING', 'CLOSURE', 'EXTRACT', 'FILING', 'APPEAL', 'OTHER');
-- Its nature (« jugement.nature »), read from its words by the worker; any other one is OTHER.
CREATE TYPE insolvency_nature AS ENUM (
  'OPENING_SAFEGUARD', 'OPENING_RECOVERY', 'OPENING_LIQUIDATION', 'EXTENSION',
  'CONVERSION_RECOVERY', 'CONVERSION_LIQUIDATION', 'RESOLUTION_RECOVERY', 'RESOLUTION_LIQUIDATION',
  'PLAN_SAFEGUARD', 'PLAN_RECOVERY', 'PLAN_TRANSFER', 'PLAN_CHANGE', 'END_OF_PROCEDURE',
  'CLOSURE_NO_ASSETS', 'CLOSURE_PAID', 'CLAIMS_FILED', 'DISTRIBUTION_FILED',
  'PERSONAL_BANKRUPTCY', 'MANAGEMENT_BAN', 'APPEAL_REVERSAL', 'OTHER'
);

-- ---------------------------------------------------------------- The notices kept
-- One line per notice and SIREN named in it (a notice may name several companies). Neither a name nor an address: the
-- SIREN, the judgment, the court and the address of the notice at the BODACC. Written once, by the worker.
CREATE TABLE insolvency_notices (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  siren text NOT NULL CHECK (siren ~ '^[0-9]{9}$'),
  -- The number of the notice at the BODACC (« A202600123456 »).
  bodacc_id text NOT NULL CHECK (bodacc_id ~ '^[A-Z][0-9]{6,20}$'),
  kind insolvency_kind NOT NULL,
  published_on date NOT NULL,
  family insolvency_family NOT NULL,
  nature insolvency_nature NOT NULL,
  -- The day of the judgment: a cancellation does not always give it.
  judged_on date,
  court text CHECK (char_length(btrim(court)) BETWEEN 1 AND 200 AND court !~ '[[:cntrl:]]'),
  -- The page of the notice at the BODACC, opened from the case: 280 characters after the domain at most, as the worker
  -- reads it (a repetition count of PostgreSQL stops at 255).
  url text NOT NULL CHECK (url ~ '^https://www\.bodacc\.fr/[A-Za-z0-9/._?=:&%-]+$' AND char_length(url) <= 302),
  recorded_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT insolvency_notices_once UNIQUE (bodacc_id, siren)
);
CREATE INDEX insolvency_notices_siren ON insolvency_notices (siren);

CALL app.secure('insolvency_notices');
-- Seen by whoever sees a debtor with that SIREN: the policy of the debtors decides.
CREATE POLICY staff_read ON insolvency_notices FOR SELECT TO legarec_staff USING (siren IN (SELECT d.siren FROM public.debtors d WHERE d.siren IS NOT NULL));
CREATE POLICY worker_all ON insolvency_notices TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url, recorded_at) ON insolvency_notices TO legarec_staff;
GRANT SELECT (id, siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url, recorded_at),
  INSERT (siren, bodacc_id, kind, published_on, family, nature, judged_on, court, url) ON insolvency_notices TO legarec_worker;

-- ---------------------------------------------------------------- The days read
-- Each day of publication read, with how many notices of collective procedures it held and how many lines named a debtor
-- here: the next reading starts after the last day read, 14 days back at most.
CREATE TABLE insolvency_reads (
  day date PRIMARY KEY,
  notices integer NOT NULL CHECK (notices >= 0),
  matched integer NOT NULL CHECK (matched >= 0),
  read_at timestamptz(3) NOT NULL DEFAULT now()
);
CALL app.secure('insolvency_reads');
CREATE POLICY worker_all ON insolvency_reads TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (day, notices, matched, read_at), INSERT (day, notices, matched), UPDATE (notices, matched, read_at) ON insolvency_reads TO legarec_worker;
-- Kept a year.
CREATE POLICY retention_purge ON insolvency_reads FOR DELETE TO legarec_retention USING (read_at < now() - interval '1 year');
CREATE POLICY retention_read ON insolvency_reads FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (day, read_at), DELETE ON insolvency_reads TO legarec_retention;

-- ---------------------------------------------------------------- What a case knows of a notice
-- A line per case and notice of its debtor: written when the case is told (a line of its history, a notification), or
-- when the suspension is lifted, with who lifted it, when and why. A notice without a lifted line suspends the case, told
-- or not yet: the link goes through the SIREN of the debtor, so a SIREN corrected makes it again.
CREATE TABLE case_insolvencies (
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  notice_id uuid NOT NULL REFERENCES insolvency_notices (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  lifted_at timestamptz(3),
  lifted_by uuid,
  lift_reason text CHECK (char_length(btrim(lift_reason)) BETWEEN 10 AND 500 AND lift_reason !~ '[[:cntrl:]]'),
  PRIMARY KEY (case_id, notice_id),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT case_insolvencies_lift CHECK ((lifted_at IS NULL) = (lifted_by IS NULL) AND (lifted_at IS NULL) = (lift_reason IS NULL))
);
CREATE INDEX case_insolvencies_notice ON case_insolvencies (notice_id);

-- Read by whoever reads the case; written by the functions below alone.
CALL app.secure_case_table('case_insolvencies');
DROP POLICY staff_insert ON case_insolvencies;
DROP POLICY staff_update ON case_insolvencies;
DROP POLICY staff_delete ON case_insolvencies;
CREATE POLICY case_not_forgotten_add ON case_insolvencies AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON case_insolvencies AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (case_id, creditor_id, notice_id, created_at, lifted_at, lifted_by, lift_reason) ON case_insolvencies TO legarec_staff;
-- The worker reads them with their case (its key holds the creditor) to know which notice it told.
GRANT SELECT (case_id, creditor_id, notice_id, lifted_at) ON case_insolvencies TO legarec_worker;

-- ---------------------------------------------------------------- A new kind of notification
-- A value of the type once this migration is over: below, only the text of its name is compared.
ALTER TYPE notification_kind ADD VALUE 'DEBTOR_INSOLVENT';
-- The kinds a notification about a case may have: those the migrations before this one allowed, whatever another lot of
-- the same days added, and this one.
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
    SELECT 'DEBTOR_INSOLVENT'
  ) kinds;
  EXECUTE 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case CHECK '
    || '(case_id IS NULL OR (creditor_id IS NOT NULL AND kind::text IN (' || allowed || ')))';
END
$$;

-- ---------------------------------------------------------------- The functions
GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, siren, published_on, recorded_at), DELETE ON insolvency_notices TO legarec_definer;
CREATE POLICY definer_read ON insolvency_notices FOR SELECT TO legarec_definer USING (true);
CREATE POLICY definer_purge ON insolvency_notices FOR DELETE TO legarec_definer USING (true);
GRANT SELECT (case_id, notice_id, lifted_at), INSERT (case_id, creditor_id, notice_id, lifted_at, lifted_by, lift_reason),
  UPDATE (lifted_at, lifted_by, lift_reason) ON case_insolvencies TO legarec_definer;
CREATE POLICY definer_read ON case_insolvencies FOR SELECT TO legarec_definer USING (true);
CREATE POLICY definer_add ON case_insolvencies FOR INSERT TO legarec_definer WITH CHECK (app.case_writable(case_id));
-- Lifted once: a line lifted stays as it is.
CREATE POLICY definer_lift ON case_insolvencies FOR UPDATE TO legarec_definer USING (lifted_at IS NULL) WITH CHECK (lifted_at IS NOT NULL);
SET LOCAL ROLE legarec_definer;

-- For the worker alone: a case and a notice of its debtor not told yet. A line in the history of the case, with what the
-- worker read of the notice, then a notification to the officer of the case, or to the manager when the case has none or
-- its officer has left the firm. Once per case and notice; false when there is nothing to tell (told already, the case
-- closed, or its debtor no longer has that SIREN).
CREATE FUNCTION app.tell_insolvency(target uuid, notice uuid, detail text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  chosen record;
  reader uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- The case locked: a lifting at the same time waits for the end of this one (app.lift_insolvency).
  SELECT c.id, c.creditor_id, c.officer_id INTO chosen FROM public.cases c
  WHERE c.id = target AND c.closed_on IS NULL AND c.anonymized_at IS NULL
    AND EXISTS (SELECT 1 FROM public.debtors d JOIN public.insolvency_notices n ON n.siren = d.siren WHERE d.id = c.debtor_id AND n.id = notice)
  FOR UPDATE OF c;
  IF chosen.id IS NULL OR EXISTS (SELECT 1 FROM public.case_insolvencies i WHERE i.case_id = target AND i.notice_id = notice) THEN
    RETURN false;
  END IF;
  INSERT INTO public.case_insolvencies (case_id, creditor_id, notice_id) VALUES (chosen.id, chosen.creditor_id, notice);
  PERFORM app.add_case_event(chosen.id, 'INSOLVENCY_PUBLISHED', 'Procédure collective publiée au BODACC', detail, 'danger'::public.event_tone, false);
  SELECT u.id INTO reader FROM public.users u WHERE u.id = chosen.officer_id AND u.status = 'ACTIVE';
  IF reader IS NULL THEN
    SELECT u.id INTO reader FROM public.users u WHERE u.role = 'COLLECTION_MANAGER' AND u.status = 'ACTIVE' ORDER BY u.id LIMIT 1;
  END IF;
  IF reader IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id)
    VALUES (reader, 'DEBTOR_INSOLVENT'::text::public.notification_kind, reader, reader, chosen.id, chosen.creditor_id);
  END IF;
  RETURN true;
END
$$;
REVOKE ALL ON FUNCTION app.tell_insolvency(uuid, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.tell_insolvency(uuid, uuid, text) TO legarec_worker;

-- « Lever la suspension »: by the manager, or by the Director on a case of their own, with a reason kept on the lines and
-- in the history. Every notice of the debtor not lifted for the case is lifted at once, as the case showed them: the
-- latest one and how many (`latest`, `expected`), refused otherwise (LG409), as on a closed case. A new notice published
-- afterwards suspends the case again. Returns how many notices it lifted.
CREATE FUNCTION app.lift_insolvency(target uuid, latest uuid, expected integer, reason text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  chosen record;
  pending uuid[];
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR app.staff_role() NOT IN ('COLLECTION_MANAGER', 'DIRECTOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  -- The case locked: the worker tells it after, or before, never meanwhile (app.tell_insolvency).
  SELECT c.id, c.creditor_id, c.officer_id, c.closed_on, c.anonymized_at, d.siren INTO chosen
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id WHERE c.id = target FOR UPDATE OF c;
  IF chosen.id IS NULL OR NOT app.can_read_case(chosen.officer_id) THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(chosen.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT coalesce(array_agg(n.id ORDER BY n.published_on DESC, n.recorded_at DESC, n.id DESC), '{}') INTO pending
  FROM public.insolvency_notices n
  WHERE n.siren = chosen.siren
    AND NOT EXISTS (SELECT 1 FROM public.case_insolvencies i WHERE i.case_id = target AND i.notice_id = n.id AND i.lifted_at IS NOT NULL);
  IF chosen.closed_on IS NOT NULL OR chosen.anonymized_at IS NOT NULL OR cardinality(pending) = 0
    OR pending[1] IS DISTINCT FROM latest OR cardinality(pending) IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.case_insolvencies i SET lifted_at = now(), lifted_by = me, lift_reason = btrim(reason)
  WHERE i.case_id = target AND i.notice_id = ANY (pending) AND i.lifted_at IS NULL;
  INSERT INTO public.case_insolvencies (case_id, creditor_id, notice_id, lifted_at, lifted_by, lift_reason)
  SELECT target, chosen.creditor_id, p.id, now(), me, btrim(reason) FROM unnest(pending) AS p(id)
  WHERE NOT EXISTS (SELECT 1 FROM public.case_insolvencies i WHERE i.case_id = target AND i.notice_id = p.id);
  PERFORM app.log('INSOLVENCY_SUSPENSION_LIFTED', 'case', target, jsonb_build_object('count', least(cardinality(pending), 999)));
  PERFORM app.add_case_event(target, 'INSOLVENCY_LIFTED', 'Suspension levée malgré la procédure collective', btrim(reason), 'warning'::public.event_tone, false);
  RETURN cardinality(pending);
END
$$;
REVOKE ALL ON FUNCTION app.lift_insolvency(uuid, uuid, integer, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lift_insolvency(uuid, uuid, integer, text) TO legarec_staff;

-- Every night, by the retention: a notice goes once no case keeps a line of it and no debtor with a case not anonymized
-- has its SIREN (a SIREN corrected since, the last case of the debtor anonymized).
CREATE FUNCTION app.purge_insolvency_notices() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed integer;
BEGIN
  DELETE FROM public.insolvency_notices n
  WHERE NOT EXISTS (SELECT 1 FROM public.case_insolvencies i WHERE i.notice_id = n.id)
    AND NOT EXISTS (SELECT 1 FROM public.debtors d JOIN public.cases c ON c.debtor_id = d.id WHERE d.siren = n.siren AND c.anonymized_at IS NULL);
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
REVOKE ALL ON FUNCTION app.purge_insolvency_notices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.purge_insolvency_notices() TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- ---------------------------------------------------------------- Retention
-- The lines of a case go with what it holds about its debtor (the reason typed, the notice that names them). A new
-- version of app.forget_case() (migration 20261207070000_sealed_letters), still owned by legarec_forgetter.
CREATE POLICY forgetter_all ON case_insolvencies TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON case_insolvencies TO legarec_forgetter;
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
