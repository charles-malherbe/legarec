-- Question 410 (answer of the user of 11/12/2026), what was left of it: the Developer under the administrative delegation
-- handles the cases he reads for the Director as the Responsable du recouvrement does. 20261213230000_developer_money opened
-- him the payments and the plans; these functions and policies still refused him by his role, whatever his delegation:
--   - app.settle_sending: « Envois incertains » of Relances (PUT /staff/sendings/:id/settlement);
--   - app.correct_debtor (and the policy definer_correct of debtors), app.change_debtor_details, app.confirm_debtor_address:
--     « Modifier le débiteur » and « Confirmer l'adresse » of a case (PUT /staff/cases/:id/debtor,
--     PUT /staff/cases/:id/debtor-details, POST /staff/cases/:id/address/confirm);
--   - the policies of call_campaigns: the campaigns of calls, read, created and archived from the page Appels;
--   - app.call_transcript: « Lire la transcription » of a call (GET /staff/calls/transcripts/:id);
--   - app.take_incoming_call: the window of an incoming call;
--   - app.lift_sms_stop: « Lever le STOP » of the conversation of a case (one without a case stays the manager's);
--   - the policies staff_to_file and staff_upload_unfiled of documents, and app.file_document: « Documents à classer »;
--   - app.next_number: the numbers of the billing, which the delegation covers (question 275): invoices and credit notes, and
--     quotes and contracts (issued from the same « Facturation »), as that of a receipt in 20261213230000_developer_money.
--
-- What does not change: only while he acts for the Director with the administrative delegation (app.reads_as_delegate), never
-- on a case of a Director (app.can_act_on_case, app.can_read_case), never once the delegation is withdrawn (app.on_behalf_of()
-- refuses), and whatever each function refused before to everyone. Each event, audit line and row these functions write keeps
-- the Developer as the one who acted and the Director in on_behalf_of_id (app.on_behalf_of()); so do an incoming call he answers
-- and a campaign he creates, below.

-- A campaign of calls says for whom it was created, as the other rows the delegated Developer writes. The campaigns made
-- before name nobody; the default, set apart, is read by whoever creates one, never by this migration.
ALTER TABLE call_campaigns ADD COLUMN on_behalf_of_id uuid REFERENCES users (id);
ALTER TABLE call_campaigns ALTER COLUMN on_behalf_of_id SET DEFAULT app.on_behalf_of();
GRANT SELECT (on_behalf_of_id) ON call_campaigns TO legarec_staff;
-- As every collaborator who calls (question 427), and the Developer for the Director.
ALTER POLICY staff_read ON call_campaigns
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL)));
ALTER POLICY caller_add ON call_campaigns
  WITH CHECK (((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL)))
    AND created_by = (SELECT app.user_id()) AND archived_at IS NULL);
ALTER POLICY caller_archive ON call_campaigns
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL)))
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL)));

-- « Documents à classer »: the manager sees and files every document of no case, the others their own (docs/api.md, « Lignes
-- sans dossier »); the Developer for the Director as the manager. Each collaborator who reads cases drops one.
ALTER POLICY staff_to_file ON documents
  USING (case_id IS NULL AND ((SELECT app.staff_role()) = 'COLLECTION_MANAGER' OR (SELECT app.reads_as_delegate(NULL)) OR author_id = (SELECT app.user_id())));
ALTER POLICY staff_upload_unfiled ON documents
  WITH CHECK (case_id IS NULL AND ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL))));

-- « Modifier le débiteur » (policy of 20261127020000_lot_l_answers): the name of a debtor is written by app.correct_debtor for
-- the Developer acting for the Director too, from a case he acts on.
ALTER POLICY definer_correct ON debtors
  USING (((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL))) AND anonymized_at IS NULL
    AND EXISTS (SELECT 1 FROM cases c WHERE c.debtor_id = debtors.id AND c.anonymized_at IS NULL AND app.can_act_on_case(c.officer_id)));

-- The incoming call the Developer answers is taken for the Director.
GRANT UPDATE (on_behalf_of_id) ON calls TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261128050000_settle_letters, and the Developer acting for the Director: on a case he acts on only.
CREATE OR REPLACE FUNCTION app.settle_sending(target uuid, outcome text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about uuid;
  officer uuid;
  step integer;
  way text;
  kind text;
  detail text;
BEGIN
  IF NOT coalesce(app.staff_role() IN ('COLLECTION_MANAGER', 'DIRECTOR') OR app.reads_as_delegate(NULL), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF outcome IS NULL OR outcome NOT IN ('SENT', 'NOT_SENT') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT s.case_id, c.officer_id, s.level, s.channel::text, s.template INTO about, officer, step, way, kind
  FROM public.sendings s JOIN public.cases c ON c.id = s.case_id
  WHERE s.id = target AND s.channel IN ('EMAIL', 'REGISTERED_LETTER');
  IF about IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(officer) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.sendings
  SET status = CASE outcome WHEN 'SENT' THEN 'SENT'::sending_status ELSE 'FAILED'::sending_status END,
    sent_at = CASE outcome WHEN 'SENT' THEN created_at END,
    failure = CASE outcome WHEN 'NOT_SENT' THEN 'PROVIDER_UNCONFIRMED' END
  WHERE id = target AND status = 'UNCERTAIN' AND created_at <= now() - interval '48 hours';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  detail := CASE
    WHEN way = 'REGISTERED_LETTER' THEN 'Courrier recommandé · ' || CASE kind WHEN 'FRIENDLY' THEN 'relance amiable' WHEN 'FIRM' THEN 'relance ferme' WHEN 'FORMAL_NOTICE' THEN 'mise en demeure' ELSE 'courrier' END
    WHEN step IS NULL THEN 'E-mail · rappel d’échéance'
    ELSE 'E-mail · niveau ' || step
  END;
  IF app.case_writable(about) THEN
    IF outcome = 'SENT' THEN
      PERFORM app.add_case_event(about, 'REMINDER_SENT', 'Relance notée partie', detail, 'info'::event_tone, false);
    ELSE
      PERFORM app.add_case_event(about, 'REMINDER_FAILED', 'Relance notée non partie', detail, 'danger'::event_tone, false);
    END IF;
  END IF;
  PERFORM app.log(CASE outcome WHEN 'SENT' THEN 'SENDING_NOTED_SENT' ELSE 'SENDING_NOTED_NOT_SENT' END, 'sending', target, '{}'::jsonb);
END
$$;

-- As in 20261127020000_lot_l_answers, and the Developer acting for the Director, from a case he acts on. As for the manager,
-- the other cases of the debtor note the correction in the name of « Legarec ».
CREATE OR REPLACE FUNCTION app.correct_debtor(target uuid, wanted_kind debtor_kind, wanted_name text, seen text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known uuid;
  number text;
  may boolean;
  current text;
  forgotten timestamptz;
BEGIN
  IF NOT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.id, d.siren, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL INTO known, number, may
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
  WHERE c.id = target AND app.can_read_case(c.officer_id);
  IF known IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  -- As at the opening of a case with this SIREN.
  IF number IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('debtor:' || number, 0));
  END IF;
  SELECT d.name, d.anonymized_at INTO current, forgotten FROM public.debtors d WHERE d.id = known FOR UPDATE;
  IF forgotten IS NOT NULL OR current IS DISTINCT FROM seen THEN
    RETURN 'CHANGED';
  END IF;
  UPDATE public.debtors d SET name = btrim(wanted_name), kind = wanted_kind, name_confirmed = true WHERE d.id = known;
  IF NOT FOUND THEN
    RETURN 'CHANGED';
  END IF;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'DEBTOR_CORRECTED', 'Débiteur corrigé', 'Ancien nom : ' || current, 'info',
    CASE WHEN c.id = target THEN app.actor_kind() ELSE 'SYSTEM' END, CASE WHEN c.id = target THEN app.actor_id() END,
    CASE WHEN c.id = target THEN app.actor_label() ELSE 'Legarec' END, CASE WHEN c.id = target THEN app.on_behalf_of() END
  FROM public.cases c WHERE c.debtor_id = known AND c.anonymized_at IS NULL;
  RETURN 'DONE';
END
$$;

-- As in 20261207000000_debtor_details, and the Developer acting for the Director, from a case he acts on.
CREATE OR REPLACE FUNCTION app.change_debtor_details(target uuid, wanted_siret text, wanted_address text, wanted_postal_code text, wanted_city text,
  wanted_contact_name text, wanted_contact_title text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  number text;
  may boolean;
  found_case uuid;
BEGIN
  IF NOT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, d.siren, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL AND d.anonymized_at IS NULL INTO found_case, number, may
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
  WHERE c.id = target AND app.can_read_case(c.officer_id);
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF wanted_siret IS NOT NULL AND (wanted_siret !~ '^\d{14}$' OR (number IS NOT NULL AND left(wanted_siret, 9) <> number)) THEN
    RETURN 'SIRET';
  END IF;
  UPDATE public.cases c SET debtor_siret = wanted_siret, debtor_address = wanted_address, debtor_postal_code = wanted_postal_code,
    debtor_city = wanted_city, contact_name = wanted_contact_name, contact_title = wanted_contact_title
  WHERE c.id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'DEBTOR_DETAILS_CHANGED', 'Coordonnées du débiteur modifiées', 'SIRET, adresse ou interlocuteur', 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c WHERE c.id = target;
  RETURN 'DONE';
END
$$;

-- As in 20261209120000_firm_signature, and the Developer acting for the Director, from a case he acts on.
CREATE OR REPLACE FUNCTION app.confirm_debtor_address(target uuid, returned uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found_case uuid;
  may boolean;
  waiting uuid;
BEGIN
  IF NOT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL, c.address_check_sending INTO found_case, may, waiting
  FROM public.cases c WHERE c.id = target AND app.can_read_case(c.officer_id) FOR UPDATE;
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF waiting IS NULL OR waiting <> returned THEN
    RETURN 'CHANGED';
  END IF;
  UPDATE public.cases c SET address_check_since = NULL, address_check_sending = NULL, address_checked_at = clock_timestamp() WHERE c.id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'ADDRESS_CONFIRMED', 'Adresse confirmée', 'Après un courrier revenu : les courriers peuvent repartir', 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c WHERE c.id = target;
  RETURN 'DONE';
END
$$;

-- As in 20261211201000_call_transcripts_read, and the Developer acting for the Director, on a case he reads for them.
CREATE OR REPLACE FUNCTION app.call_transcript(target uuid) RETURNS TABLE (id uuid, text_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Anyone else is shown nothing, as for a call out of reach.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL), false) THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT t.id, t.text_cipher FROM public.call_transcripts t JOIN public.cases c ON c.id = t.case_id
    WHERE t.call_id = target AND app.can_read_case(c.officer_id);
END
$$;

-- As in 20261204180000_calls. The Developer takes a call only while he acts for the Director, and only on a case he reads for
-- them (never one of a Director): answered, it is taken for the Director.
CREATE OR REPLACE FUNCTION app.take_incoming_call(answered boolean) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  mine text;
  ringing uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR (app.staff_role() = 'DEVELOPER' AND NOT app.reads_as_delegate(NULL)) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT u.extension INTO mine FROM public.users u WHERE u.id = app.user_id();
  IF mine IS NULL THEN
    RETURN false;
  END IF;
  SELECT l.id INTO ringing FROM public.calls l
  WHERE l.direction = 'INBOUND' AND l.extension = mine AND l.seen_at IS NULL AND l.started_at > now() - interval '2 minutes'
    AND (app.staff_role() IS DISTINCT FROM 'DEVELOPER' OR EXISTS (SELECT 1 FROM public.cases c WHERE c.id = l.case_id AND app.reads_as_delegate(c.officer_id)))
  ORDER BY l.started_at DESC LIMIT 1 FOR UPDATE;
  IF ringing IS NULL THEN
    RETURN false;
  END IF;
  UPDATE public.calls SET seen_at = now(),
    answered_at = CASE WHEN answered THEN now() END,
    taken_by = CASE WHEN answered THEN app.user_id() END,
    on_behalf_of_id = CASE WHEN answered THEN app.on_behalf_of() END
  WHERE id = ringing;
  RETURN true;
END
$$;

-- As in 20261205172000_lift_sms_stop, and the Developer acting for the Director, on the conversation of a case he acts on; a
-- conversation without a case stays the manager's.
CREATE OR REPLACE FUNCTION app.lift_sms_stop(thread uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  chosen record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL
    OR NOT coalesce(app.staff_role() IN ('COLLECTION_MANAGER', 'DIRECTOR') OR app.reads_as_delegate(NULL), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.case_id, c.counterpart INTO chosen FROM public.conversations c WHERE c.id = thread AND c.kind = 'SMS';
  IF chosen.id IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF chosen.case_id IS NULL THEN
    IF app.staff_role() IS DISTINCT FROM 'COLLECTION_MANAGER' THEN
      PERFORM app.refuse('42501');
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM public.cases c WHERE c.id = chosen.case_id AND app.can_act_on_case(c.officer_id)) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.phone_opt_outs SET lifted_at = now(), lifted_by = me WHERE phone = chosen.counterpart::text AND lifted_at IS NULL;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  PERFORM app.log('SMS_STOP_LIFTED', 'conversation', chosen.id, '{}'::jsonb);
  RETURN true;
END
$$;

-- As in 20261207080000_document_filing: as its reader sees it (policy staff_to_file, above), the Developer acting for the
-- Director as the manager; to an open case he acts on.
CREATE OR REPLACE FUNCTION app.file_document(target uuid, wanted_case uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  filed record;
  joined record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Of no case, and the manager's or one's own. Neither the file of a debtor nor the deposit of a creditor, which their
  -- message or their claim takes; neither erased nor blocked by the antivirus.
  SELECT d.id, d.original_name INTO filed FROM public.documents d
  WHERE d.id = target AND d.case_id IS NULL AND d.uploaded_by_debtor IS NULL AND d.uploaded_by_creditor IS NULL AND d.purged_at IS NULL
    AND d.scan_status IN ('PENDING', 'CLEAN') AND (app.staff_role() = 'COLLECTION_MANAGER' OR app.reads_as_delegate(NULL) OR d.author_id = app.user_id())
  FOR UPDATE OF d;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- An open case one acts on, which stays open until the end of the transaction.
  SELECT c.id, c.creditor_id INTO joined FROM public.cases c
  WHERE c.id = wanted_case AND c.closed_on IS NULL AND app.can_act_on_case(c.officer_id)
  FOR SHARE OF c;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.documents d SET case_id = joined.id, creditor_id = joined.creditor_id, filed_at = now(), filed_by = app.user_id() WHERE d.id = target;
  PERFORM app.add_case_event(joined.id, 'DOCUMENT_FILED', 'Document rattaché au dossier', filed.original_name, 'info', false);
  PERFORM app.log('DOCUMENT_FILED', 'document', target, '{}');
END
$$;

-- As in 20261213230000_developer_money, and the numbers of the billing the administrative delegation covers (question 275):
-- invoices (app.issue_invoice, app.validate_remittances), credit notes (app.issue_credit_note), quotes and contracts
-- (app.issue_commercial), each of which asks app.acts_as_director('ADMINISTRATIVE') first. The number of a case stays refused
-- to him (he opens none), and every other.
CREATE OR REPLACE FUNCTION app.next_number(wanted text, OUT for_year integer, OUT number integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'SYSTEM')
    OR (app.staff_role() = 'DEVELOPER' AND NOT (wanted IN ('RECEIPT', 'INVOICE', 'CREDIT_NOTE', 'QUOTE', 'CONTRACT') AND app.reads_as_delegate(NULL))) THEN
    RAISE EXCEPTION 'number refused' USING ERRCODE = 'insufficient_privilege';
  END IF;
  for_year := extract(year FROM now() AT TIME ZONE 'Europe/Paris');
  INSERT INTO public.number_sequences AS s (kind, year, last_value) VALUES (wanted, for_year, 1)
  ON CONFLICT (kind, year) DO UPDATE SET last_value = s.last_value + 1
  RETURNING last_value INTO number;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
