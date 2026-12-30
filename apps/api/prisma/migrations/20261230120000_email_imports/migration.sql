-- « Importer depuis Resend » (request of the user, 30/12/2026: « Lister via Resend API Key les emails envoyés et les ajouter
-- à l'historique débiteurs »). An import asked by the Director or the manager reads the list of the e-mails sent by the
-- account of Resend. One whose only recipient is a contact of a case joins it: a line here, shown among the exchanges, and a
-- line of its history on the day it left. The list alone is read, never the message: a reminder holds the access code of its
-- debtor. An e-mail that finds no case is kept nowhere, its address neither. It is no line of `sendings`: nobody knows what
-- it was, so it counts neither as a reminder nor in the limits of contacts.

CREATE TABLE email_imports (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- The identifier Resend gave the e-mail: one row each, however many imports read it.
  provider_ref text NOT NULL UNIQUE CHECK (provider_ref ~ '^[A-Za-z0-9_-]{1,100}$'),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  sent_at timestamptz(3) NOT NULL,
  subject text CHECK (char_length(subject) BETWEEN 1 AND 300 AND subject !~ '[[:cntrl:]]'),
  -- What became of it, as Resend last said.
  state text NOT NULL CHECK (state IN ('SENT', 'DELIVERED', 'UNDELIVERED', 'COMPLAINED')),
  -- Made up outside production: nothing was sent.
  simulated boolean NOT NULL DEFAULT false,
  imported_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX email_imports_case ON email_imports (case_id, sent_at DESC);

-- Read with its case; written by app.add_email_import only.
CALL app.secure('email_imports');
CREATE POLICY staff_read ON email_imports FOR SELECT TO legarec_staff USING (case_id IN (SELECT c.id FROM public.cases c));
CREATE POLICY case_not_forgotten_add ON email_imports AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON email_imports AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (id, case_id, sent_at, subject, state, simulated, imported_by) ON email_imports TO legarec_staff;
CREATE POLICY definer_all ON email_imports TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT (id, provider_ref, state), INSERT (provider_ref, case_id, creditor_id, sent_at, subject, state, simulated, imported_by), UPDATE (state)
  ON email_imports TO legarec_definer;

-- A case forgotten loses them, as the letters imported.
CREATE FUNCTION app.forget_email_imports() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.email_imports WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_email_imports AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_email_imports();
CREATE POLICY forgetter_all ON email_imports TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON email_imports TO legarec_forgetter;

-- ---------------------------------------------------------------- Where each import stands, as those of the letters

CREATE TABLE email_import_runs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  since date NOT NULL,
  status letter_import_run_status NOT NULL DEFAULT 'ASKED',
  -- The code of the failure, never what Resend answered.
  failure text CHECK (failure ~ '^[A-Z_]{1,40}$'),
  -- E-mails read at Resend; added to a case; already there; and those whose address belongs to several cases.
  read_count integer NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  added_count integer NOT NULL DEFAULT 0 CHECK (added_count >= 0),
  known_count integer NOT NULL DEFAULT 0 CHECK (known_count >= 0),
  several_count integer NOT NULL DEFAULT 0 CHECK (several_count >= 0),
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  asked_at timestamptz(3) NOT NULL DEFAULT now(),
  finished_at timestamptz(3),
  CONSTRAINT email_import_runs_counts CHECK (added_count + known_count + several_count <= read_count),
  CONSTRAINT email_import_runs_failure CHECK ((status = 'FAILED') = (failure IS NOT NULL)),
  CONSTRAINT email_import_runs_finished CHECK ((status IN ('DONE', 'FAILED')) = (finished_at IS NOT NULL))
);
CREATE INDEX email_import_runs_asked ON email_import_runs (asked_at DESC);

CALL app.secure('email_import_runs');
CREATE POLICY staff_read ON email_import_runs FOR SELECT TO legarec_staff USING (
  (SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)));
CREATE POLICY staff_add ON email_import_runs FOR INSERT TO legarec_staff WITH CHECK (
  ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)))
  AND status = 'ASKED' AND asked_by = (SELECT app.user_id()));
CREATE POLICY staff_follow ON email_import_runs FOR UPDATE TO legarec_staff
  USING (asked_by = (SELECT app.user_id()) AND status IN ('ASKED', 'RUNNING'))
  WITH CHECK (asked_by = (SELECT app.user_id()));
GRANT SELECT (id, since, status, failure, read_count, added_count, known_count, several_count, asked_by, asked_at, finished_at) ON email_import_runs TO legarec_staff;
GRANT INSERT (since) ON email_import_runs TO legarec_staff;
GRANT UPDATE (status, failure, read_count, added_count, known_count, several_count, finished_at) ON email_import_runs TO legarec_staff;
CREATE POLICY retention_read ON email_import_runs FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON email_import_runs FOR DELETE TO legarec_retention USING (asked_at < now() - interval '6 months');
GRANT SELECT (asked_at), DELETE ON email_import_runs TO legarec_retention;

-- ---------------------------------------------------------------- One e-mail of the list

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What becomes of an e-mail read at Resend: ADDED to the only case its address belongs to; when it belongs to several, to
-- the only one whose reference or invoice its subject names, else SEVERAL; KNOWN when the application already shows it (a
-- sending, or an earlier import, whose state is then brought up to date); NONE without any case the author reads, or for the
-- address of an account of the application. The address is compared, then forgotten.
CREATE FUNCTION app.add_email_import(ref text, recipient text, sent timestamptz, about text, said text, made_up boolean) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  address constant text := lower(btrim(recipient));
  matching uuid[];
  chosen uuid;
  creditor_of uuid;
BEGIN
  IF NOT coalesce(app.actor_kind() = 'STAFF' AND (app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL)), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.email_imports SET state = said WHERE provider_ref = ref;
  IF FOUND OR EXISTS (SELECT 1 FROM public.sendings s WHERE s.provider_ref = ref) THEN
    RETURN 'KNOWN';
  END IF;
  IF EXISTS (SELECT 1 FROM public.users u WHERE lower(u.email) = address) THEN
    RETURN 'NONE';
  END IF;
  SELECT coalesce(array_agg(DISTINCT c.id), '{}') INTO matching
  FROM public.case_contacts k JOIN public.cases c ON c.id = k.case_id
  WHERE k.kind = 'EMAIL' AND k.value_normalized = address AND c.anonymized_at IS NULL;
  IF cardinality(matching) > 1 AND about IS NOT NULL THEN
    SELECT coalesce(array_agg(c.id), '{}') INTO matching FROM public.cases c
    WHERE c.id = ANY (matching) AND (position(lower(c.reference) IN lower(about)) > 0
      OR EXISTS (SELECT 1 FROM public.case_invoices i WHERE i.case_id = c.id
        AND ((char_length(i.number) >= 4 AND position(lower(i.number) IN lower(about)) > 0) OR position(lower(i.reference) IN lower(about)) > 0)));
    IF cardinality(matching) <> 1 THEN
      RETURN 'SEVERAL';
    END IF;
  END IF;
  IF cardinality(matching) > 1 THEN
    RETURN 'SEVERAL';
  END IF;
  SELECT c.id, c.creditor_id INTO chosen, creditor_of FROM public.cases c WHERE c.id = matching[1] AND app.can_read_case(c.officer_id);
  IF chosen IS NULL OR NOT app.case_writable(chosen) THEN
    RETURN 'NONE';
  END IF;
  -- One of the application whose answer was lost: Resend never gave its identifier back.
  IF EXISTS (SELECT 1 FROM public.sendings s WHERE s.case_id = chosen AND s.channel = 'EMAIL' AND NOT s.simulated
      AND coalesce(s.provider_ref, 'unknown') = 'unknown' AND coalesce(s.sent_at, s.created_at) BETWEEN sent - interval '10 minutes' AND sent + interval '10 minutes') THEN
    RETURN 'KNOWN';
  END IF;
  INSERT INTO public.email_imports (provider_ref, case_id, creditor_id, sent_at, subject, state, simulated, imported_by)
  VALUES (ref, chosen, creditor_of, sent, about, said, made_up, app.user_id());
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id, occurred_at)
  VALUES (chosen, creditor_of, 'EMAIL_IMPORTED', 'E-mail envoyé par Resend', concat_ws(' · ', about, 'importé de Resend'), 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of(), sent);
  RETURN 'ADDED';
END
$$;
REVOKE ALL ON FUNCTION app.add_email_import(text, text, timestamptz, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.add_email_import(text, text, timestamptz, text, text, boolean) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
