-- The letters sent through MySendingBox outside the application (request of the user, 13/12/2026: « Récupérer les courriers
-- déjà envoyés par MySendingBox et les associer aux débiteurs existants »): before it went live, or from the site of
-- MySendingBox itself. An import asked by the Director or the manager reads them (live letters only, never one that Legarec
-- sent: those name their line in `metadata[sending_id]`) and keeps each one here, once, until it is matched with a case: by
-- a person, or by the import itself when one case only has the same name and the same postal code (question 452). Matched,
-- the letter becomes a line of `sendings` (template IMPORTED), sent on its own date, followed and proved as the letters of
-- the application; never the first letter of its case (question 451).

-- ---------------------------------------------------------------- The letters read, until they are matched

CREATE TYPE letter_import_status AS ENUM ('PENDING', 'MATCHED', 'IGNORED');

CREATE TABLE letter_imports (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- The identifier MySendingBox gave the letter: one row each, however many imports read it.
  provider_ref text NOT NULL UNIQUE CHECK (provider_ref ~ '^[A-Za-z0-9_-]{1,100}$'),
  sent_at timestamptz(3) NOT NULL,
  postage sending_channel NOT NULL CHECK (postage IN ('LETTER', 'REGISTERED_LETTER')),
  -- The number La Poste tracks a registered letter by, and the day it was delivered, as MySendingBox said them.
  tracking_number text CHECK (tracking_number ~ '^[0-9A-Z]{11,15}$'),
  delivered_at timestamptz(3),
  -- To whom it went, as MySendingBox kept it: what a person needs to know the debtor, cut to the room of an address line.
  recipient_name text CHECK (char_length(recipient_name) BETWEEN 1 AND 45 AND recipient_name !~ '[[:cntrl:]]'),
  recipient_line text CHECK (char_length(recipient_line) BETWEEN 1 AND 45 AND recipient_line !~ '[[:cntrl:]]'),
  recipient_postal_code text CHECK (char_length(recipient_postal_code) BETWEEN 1 AND 10 AND recipient_postal_code !~ '[[:cntrl:]]'),
  recipient_city text CHECK (char_length(recipient_city) BETWEEN 1 AND 45 AND recipient_city !~ '[[:cntrl:]]'),
  -- Made up by the simulation (outside « Production »): its line says « envoi simulé », and nobody asks MySendingBox about it.
  simulated boolean NOT NULL DEFAULT false,
  status letter_import_status NOT NULL DEFAULT 'PENDING',
  case_id uuid,
  creditor_id uuid,
  -- Its line of `sendings`, while it is matched.
  sending_id uuid,
  -- Matched by the import itself (question 452), in the name of who asked for it.
  automatic boolean NOT NULL DEFAULT false,
  matched_by uuid REFERENCES users (id),
  matched_at timestamptz(3),
  imported_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  -- Written here, never passed: 6 months for a letter nobody matched (pending or ignored); a matched one stays with its case.
  expires_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Europe/Paris')::date + interval '6 months')::date,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CHECK (case_id IS NULL OR creditor_id IS NOT NULL),
  CONSTRAINT letter_imports_matched CHECK ((status = 'MATCHED') = (case_id IS NOT NULL AND sending_id IS NOT NULL AND matched_by IS NOT NULL AND matched_at IS NOT NULL)),
  CONSTRAINT letter_imports_unmatched CHECK (status = 'MATCHED' OR (creditor_id IS NULL AND sending_id IS NULL AND matched_by IS NULL AND matched_at IS NULL AND NOT automatic)),
  CONSTRAINT letter_imports_tracking_number CHECK (tracking_number IS NULL OR postage = 'REGISTERED_LETTER')
);
CREATE INDEX letter_imports_pending ON letter_imports (sent_at DESC) WHERE status = 'PENDING';
CREATE INDEX letter_imports_case ON letter_imports (case_id) WHERE case_id IS NOT NULL;
CREATE UNIQUE INDEX letter_imports_sending ON letter_imports (sending_id) WHERE sending_id IS NOT NULL;
CREATE INDEX letter_imports_expires ON letter_imports (expires_on) WHERE status <> 'MATCHED';

-- Read and written by the Director and the manager, and by the Developer for the Director under the administrative
-- delegation (question 410), as the creditors: a letter not matched belongs to no case yet. A matched one is read with its
-- case. The import adds them in the name of who asked for it; a person ignores one, or takes it back. Matched and
-- dissociated by the functions below only.
CALL app.secure('letter_imports');
CREATE POLICY staff_read ON letter_imports FOR SELECT TO legarec_staff USING (
  ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)))
  AND (case_id IS NULL OR case_id IN (SELECT c.id FROM public.cases c)));
CREATE POLICY staff_add ON letter_imports FOR INSERT TO legarec_staff WITH CHECK (
  ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)))
  AND status = 'PENDING' AND case_id IS NULL AND imported_by = (SELECT app.user_id()));
CREATE POLICY staff_change ON letter_imports FOR UPDATE TO legarec_staff
  USING (((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL))) AND case_id IS NULL)
  WITH CHECK (((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)))
    AND status IN ('PENDING', 'IGNORED') AND case_id IS NULL);
CREATE POLICY case_not_forgotten_add ON letter_imports AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON letter_imports AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));
GRANT SELECT (id, provider_ref, sent_at, postage, tracking_number, delivered_at, recipient_name, recipient_line, recipient_postal_code, recipient_city,
  simulated, status, case_id, creditor_id, sending_id, automatic, matched_by, matched_at, imported_by, created_at, expires_on) ON letter_imports TO legarec_staff;
GRANT INSERT (provider_ref, sent_at, postage, tracking_number, delivered_at, recipient_name, recipient_line, recipient_postal_code, recipient_city, simulated)
  ON letter_imports TO legarec_staff;
GRANT UPDATE (status) ON letter_imports TO legarec_staff;

-- The purge of the night: a letter nobody matched, once its 6 months are over.
CREATE POLICY retention_read ON letter_imports FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON letter_imports FOR DELETE TO legarec_retention
  USING (status <> 'MATCHED' AND expires_on <= (now() AT TIME ZONE 'Europe/Paris')::date);
GRANT SELECT (status, expires_on), DELETE ON letter_imports TO legarec_retention;

-- A case forgotten (5 years after its close, or an erasure asked) loses the letters matched with it, with what they say of
-- its debtor. A trigger rather than a new version of app.forget_case(), as for the requests to the creditor: its line of
-- `sendings` goes with the others of the case.
CREATE FUNCTION app.forget_letter_imports() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.letter_imports WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_letter_imports AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_letter_imports();
CREATE POLICY forgetter_all ON letter_imports TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON letter_imports TO legarec_forgetter;

-- ---------------------------------------------------------------- The imported letter, a line of sendings

ALTER TABLE sendings DROP CONSTRAINT sendings_template_check;
ALTER TABLE sendings ADD CONSTRAINT sendings_template_check
  CHECK (template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'CLEARANCE', 'INSTALLMENT', 'DOCUMENT', 'PORTAL_NOTICE', 'IMPORTED'));
-- A letter, simple or registered: never an e-mail.
ALTER TABLE sendings ADD CONSTRAINT sendings_imported CHECK (template <> 'IMPORTED' OR channel IN ('LETTER', 'REGISTERED_LETTER'));

-- As before (migration 20261209140000_reported_failure_sent), and the imported letter: written whole by
-- app.match_letter_import alone, sent on its own date, with what MySendingBox already said of it (posted, delivered, its
-- number); its file is kept once afterwards, by the worker. Everything else stays as it was.
CREATE OR REPLACE FUNCTION app.keep_sending() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  -- A failure reported by the provider, of an e-mail, proved to have left: the one way back (question 223).
  proved boolean := TG_OP = 'UPDATE' AND OLD.status = 'FAILED' AND NEW.status = 'SENT' AND OLD.channel = 'EMAIL'
    AND OLD.failure IN ('PROVIDER_FAILED', 'PROVIDER_SUPPRESSED') AND NOT OLD.simulated AND NOT NEW.simulated
    AND NEW.failure IS NULL AND NEW.sent_at IS NOT NULL AND NEW.confirmed_at IS NOT NULL AND NEW.sent_at = NEW.confirmed_at
    AND NEW.document_id IS NOT DISTINCT FROM OLD.document_id;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.template = 'IMPORTED' THEN
      IF current_user <> 'legarec_definer' OR NEW.status <> 'SENT' OR NEW.sent_at IS NULL OR NEW.provider_ref IS NULL OR NEW.failure IS NOT NULL
        OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL
        OR NEW.document_id IS NOT NULL
        OR (NEW.simulated AND (NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.tracking_number IS NOT NULL)) THEN
        RAISE EXCEPTION 'an imported letter is written whole, by its function' USING ERRCODE = 'insufficient_privilege';
      END IF;
      RETURN NEW;
    END IF;
    IF NEW.status <> 'QUEUED' OR NEW.simulated OR NEW.sent_at IS NOT NULL OR NEW.provider_ref IS NOT NULL OR NEW.failure IS NOT NULL
      OR NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL
      OR NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL THEN
      RAISE EXCEPTION 'a sending starts queued' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.id, NEW.case_id, NEW.creditor_id, NEW.channel, NEW.template, NEW.level, NEW.contact_id, NEW.created_by, NEW.on_behalf_of_id, NEW.created_at)
      IS DISTINCT FROM (OLD.id, OLD.case_id, OLD.creditor_id, OLD.channel, OLD.template, OLD.level, OLD.contact_id, OLD.created_by, OLD.on_behalf_of_id, OLD.created_at)
    OR (NOT proved AND OLD.status IN ('SENT', 'FAILED') AND (NEW.status, NEW.simulated, NEW.provider_ref, NEW.failure, NEW.sent_at)
      IS DISTINCT FROM (OLD.status, OLD.simulated, OLD.provider_ref, OLD.failure, OLD.sent_at))
    -- The file of a settled line never changes; that of an imported letter is kept once, after it was matched.
    OR (NOT proved AND OLD.status IN ('SENT', 'FAILED') AND NEW.document_id IS DISTINCT FROM OLD.document_id
      AND NOT (OLD.template = 'IMPORTED' AND OLD.document_id IS NULL AND NOT OLD.simulated))
    OR NOT ((OLD.status = 'QUEUED' AND NEW.status IN ('QUEUED', 'UNCERTAIN', 'FAILED'))
      OR (OLD.status = 'UNCERTAIN' AND NEW.status IN ('UNCERTAIN', 'SENT', 'FAILED'))
      OR (OLD.status IN ('SENT', 'FAILED') AND NEW.status = OLD.status)
      OR proved)
    OR (NEW.status <> 'SENT' AND (NEW.simulated OR NEW.sent_at IS NOT NULL OR NEW.provider_ref IS NOT NULL))
    OR (NEW.status <> 'FAILED' AND NEW.failure IS NOT NULL)
    OR (OLD.status = 'QUEUED' AND NEW.status = 'FAILED' AND coalesce(starts_with(NEW.failure, 'PROVIDER_'), false))
    OR (OLD.status = 'UNCERTAIN' AND NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)) THEN
    RAISE EXCEPTION 'a sending never goes back' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF (OLD.confirmed_at IS NOT NULL AND NEW.confirmed_at IS DISTINCT FROM OLD.confirmed_at)
    OR (OLD.delivered_at IS NOT NULL AND NEW.delivered_at IS DISTINCT FROM OLD.delivered_at)
    OR (OLD.undelivered_at IS NOT NULL AND (NEW.undelivered_at, NEW.undelivered_reason) IS DISTINCT FROM (OLD.undelivered_at, OLD.undelivered_reason)
      -- One change only: a reason that left the address alone becomes one that condemns it, on the date already written.
      AND NOT coalesce(NEW.undelivered_at = OLD.undelivered_at AND OLD.undelivered_reason IN ('BOUNCE', 'PROVIDER_FAILED')
        AND NEW.undelivered_reason IN ('HARD_BOUNCE', 'SUPPRESSED'), false))
    OR (OLD.complained_at IS NOT NULL AND NEW.complained_at IS DISTINCT FROM OLD.complained_at)
    OR (OLD.tracking_number IS NOT NULL AND NEW.tracking_number IS DISTINCT FROM OLD.tracking_number)
    OR (OLD.presented_at IS NOT NULL AND NEW.presented_at IS DISTINCT FROM OLD.presented_at)
    OR (OLD.acknowledgment_id IS NOT NULL AND NEW.acknowledgment_id IS DISTINCT FROM OLD.acknowledgment_id)
    OR ((NEW.status IN ('QUEUED', 'UNCERTAIN') OR NEW.simulated OR (NEW.status = 'FAILED' AND NOT coalesce(starts_with(NEW.failure, 'PROVIDER_'), false)))
      AND (NEW.confirmed_at IS NOT NULL OR NEW.delivered_at IS NOT NULL OR NEW.undelivered_at IS NOT NULL OR NEW.complained_at IS NOT NULL))
    OR ((NEW.status <> 'SENT' OR NEW.simulated) AND (NEW.tracking_number IS NOT NULL OR NEW.presented_at IS NOT NULL OR NEW.acknowledgment_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'what the provider said of a sending is written once' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;

-- Written by the definer for an imported letter only (app.match_letter_import).
GRANT INSERT (case_id, creditor_id, channel, template, status, simulated, provider_ref, tracking_number, sent_at, created_at, confirmed_at, delivered_at)
  ON sendings TO legarec_definer;
CREATE POLICY definer_import ON sendings FOR INSERT TO legarec_definer WITH CHECK (template = 'IMPORTED');
GRANT SELECT (id, provider_ref, sent_at, postage, tracking_number, delivered_at, recipient_name, recipient_postal_code, simulated, status, case_id,
  sending_id),
  UPDATE (status, case_id, creditor_id, sending_id, automatic, matched_by, matched_at) ON letter_imports TO legarec_definer;
CREATE POLICY definer_read ON letter_imports FOR SELECT TO legarec_definer USING (true);
CREATE POLICY definer_match ON letter_imports FOR UPDATE TO legarec_definer USING (true) WITH CHECK (true);

-- « Dissocier »: the line of an imported letter goes, and the files kept for it (the letter, its proofs) are erased with
-- it: matched with the wrong case, they would stay in the documents of another debtor. Owned by the forgetter, which alone
-- erases; called by app.unmatch_letter_import only.
GRANT SELECT (id, template, document_id, acknowledgment_id, filing_proof_id) ON sendings TO legarec_forgetter;
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE FUNCTION app.forget_imported_letter(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now(), visible_to_debtor = false,
    shared_with_creditor_at = NULL, shared_by = NULL
  FROM public.sendings s
  WHERE s.id = target AND s.template = 'IMPORTED' AND d.case_id = s.case_id AND d.purged_at IS NULL
    AND d.id IN (s.document_id, s.acknowledgment_id, s.filing_proof_id);
  DELETE FROM public.sendings WHERE id = target AND template = 'IMPORTED';
END
$$;
REVOKE ALL ON FUNCTION app.forget_imported_letter(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.forget_imported_letter(uuid) TO legarec_definer;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;

-- ---------------------------------------------------------------- Matching and dissociating

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Matches a letter read from MySendingBox with a case (`wanted`), or, without one, with the only case that the import
-- itself finds (question 452): among the cases its author reads, one alone of the same postal code whose debtor has the
-- same name, once accents, punctuation, legal forms and civilities are left out; on a case its author acts on, else the
-- letter waits for a person. Checked again here: the Director, the manager, the Developer for the Director under the
-- administrative delegation; a case they act on (never a case of someone else for the Director), not forgotten. The
-- letter becomes a line of `sendings` sent on its own date, said in the history of the case; its file and its proofs are
-- then asked of MySendingBox by the worker. The case matched, or null when the import found none.
CREATE FUNCTION app.match_letter_import(target uuid, wanted uuid) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  letter record;
  chosen uuid;
  creditor_of uuid;
  officer uuid;
  candidates integer;
  added uuid;
  by_import constant boolean := wanted IS NULL;
BEGIN
  IF NOT coalesce(app.actor_kind() = 'STAFF' AND (app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL)), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT i.id, i.provider_ref, i.sent_at, i.postage, i.tracking_number, i.delivered_at, i.recipient_name, i.recipient_postal_code, i.simulated, i.status
  INTO letter FROM public.letter_imports i WHERE i.id = target FOR UPDATE;
  IF letter.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF letter.status <> 'PENDING' THEN
    IF by_import THEN
      RETURN NULL;
    END IF;
    PERFORM app.refuse('LG409');
  END IF;
  IF by_import THEN
    IF letter.recipient_name IS NULL OR letter.recipient_postal_code IS NULL THEN
      RETURN NULL;
    END IF;
    SELECT count(*), min(c.id::text)::uuid INTO candidates, chosen
    FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
    WHERE c.anonymized_at IS NULL AND app.can_read_case(c.officer_id)
      AND replace(c.debtor_postal_code, ' ', '') = replace(letter.recipient_postal_code, ' ', '')
      AND app.plain_name(regexp_replace(coalesce(c.deposited_name, d.name), '^\s*(monsieur|madame|mademoiselle|mme|mlle|mr|m)\.?\s+', '', 'i'))
        = app.plain_name(regexp_replace(letter.recipient_name, '^\s*(monsieur|madame|mademoiselle|mme|mlle|mr|m)\.?\s+', '', 'i'));
    IF candidates <> 1 THEN
      RETURN NULL;
    END IF;
  ELSE
    chosen := wanted;
  END IF;
  SELECT c.creditor_id, c.officer_id INTO creditor_of, officer FROM public.cases c WHERE c.id = chosen AND app.can_read_case(c.officer_id);
  IF creditor_of IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(officer) OR NOT app.case_writable(chosen) THEN
    IF by_import THEN
      RETURN NULL;
    END IF;
    IF NOT app.can_act_on_case(officer) THEN
      PERFORM app.refuse('42501');
    END IF;
    PERFORM app.refuse('LG409');
  END IF;
  -- What MySendingBox already said, as the worker would have written it: delivered, so posted; a number for a registered
  -- letter only. Nothing for a letter made up by the simulation.
  INSERT INTO public.sendings (case_id, creditor_id, channel, template, status, simulated, provider_ref, tracking_number, sent_at, created_at,
    confirmed_at, delivered_at)
  VALUES (chosen, creditor_of, letter.postage, 'IMPORTED', 'SENT', letter.simulated, letter.provider_ref,
    CASE WHEN NOT letter.simulated AND letter.postage = 'REGISTERED_LETTER' THEN letter.tracking_number END, letter.sent_at, letter.sent_at,
    CASE WHEN NOT letter.simulated AND letter.delivered_at IS NOT NULL THEN letter.sent_at END,
    CASE WHEN NOT letter.simulated THEN letter.delivered_at END)
  RETURNING id INTO added;
  UPDATE public.letter_imports SET status = 'MATCHED', case_id = chosen, creditor_id = creditor_of, sending_id = added, automatic = by_import,
    matched_by = app.user_id(), matched_at = now()
  WHERE id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (chosen, creditor_of, 'LETTER_IMPORTED', 'Courrier importé de MySendingBox',
    CASE letter.postage WHEN 'REGISTERED_LETTER' THEN 'Courrier recommandé' ELSE 'Courrier simple' END
      || ' · envoyé le ' || to_char(letter.sent_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY')
      || CASE WHEN by_import THEN ' · rattaché automatiquement' ELSE '' END,
    'info', app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of());
  -- Its file and its proofs: asked of MySendingBox by the worker, never for a letter made up.
  IF NOT letter.simulated THEN
    PERFORM app.enqueue('maintenance', 'imported-letter', jsonb_build_object('sending', added), NULL, NULL);
  END IF;
  RETURN chosen;
END
$$;
REVOKE ALL ON FUNCTION app.match_letter_import(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.match_letter_import(uuid, uuid) TO legarec_staff;

-- « Dissocier »: the letter leaves its case and waits again for a person. Its line goes, with the files kept for it (an
-- imported letter never holds the address of its case: it may have gone to another one). The history of the case says it.
-- The same people, on a case they act on.
CREATE FUNCTION app.unmatch_letter_import(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  letter record;
  creditor_of uuid;
  officer uuid;
BEGIN
  IF NOT coalesce(app.actor_kind() = 'STAFF' AND (app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL)), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT i.id, i.status, i.case_id, i.sending_id, i.postage, i.sent_at INTO letter FROM public.letter_imports i WHERE i.id = target FOR UPDATE;
  IF letter.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF letter.status <> 'MATCHED' THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.creditor_id, c.officer_id INTO creditor_of, officer FROM public.cases c WHERE c.id = letter.case_id AND app.can_read_case(c.officer_id);
  IF creditor_of IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(officer) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT app.case_writable(letter.case_id) THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.forget_imported_letter(letter.sending_id);
  UPDATE public.letter_imports SET status = 'PENDING', case_id = NULL, creditor_id = NULL, sending_id = NULL, automatic = false, matched_by = NULL,
    matched_at = NULL
  WHERE id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (letter.case_id, creditor_of, 'LETTER_IMPORT_UNMATCHED', 'Courrier importé dissocié',
    CASE letter.postage WHEN 'REGISTERED_LETTER' THEN 'Courrier recommandé' ELSE 'Courrier simple' END
      || ' · envoyé le ' || to_char(letter.sent_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY') || ' · retiré du dossier avec ses pièces',
    'warning', app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of());
END
$$;
REVOKE ALL ON FUNCTION app.unmatch_letter_import(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.unmatch_letter_import(uuid) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
