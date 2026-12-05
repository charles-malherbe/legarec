-- Devis et contrats (lot S, questions 195 et 196, question 299 : option « Signature notée à la main »). « + Créer depuis un
-- modèle › Devis » et « › Contrat », modèles de la maquette :
--   * Brouillon sans numéro, à son auteur seul (comme ceux des factures), effacé 30 jours après sa dernière modification ou
--     à l'émission.
--   * Émission confirmée : numéro DE- ou CT- de sa propre suite, client et cabinet figés ; le document ne change plus. Un
--     devis vaut 30 jours ; ses lignes et ses totaux sont calculés comme ceux d'une facture.
--   * Aucune signature électronique : la réponse du client est notée à la main, une fois, avec sa date. Un devis est accepté
--     (dans sa validité) ou refusé ; un contrat est signé (date de la seconde signature).
--   * Un devis s'adresse à un créancier ou à un prospect (nom, adresse, SIREN, signataire saisis sur le devis) ; un contrat,
--     à un créancier seulement (le prospect devient créancier dans Mandants).
--   * Conservation : devis non accepté, 3 ans après son émission (prospection) ; devis accepté et contrat, 10 ans après la
--     fin de l'année de leur émission, comme les pièces comptables.

CREATE TABLE commercial_documents (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  kind text NOT NULL CHECK (kind IN ('QUOTE', 'CONTRACT')),
  template_id text NOT NULL,
  -- Drawn at the issuance: null while a draft.
  number text UNIQUE CHECK (number ~ '^(DE|CT)-[0-9]{4}-[0-9]{4,}$'),
  creditor_id uuid REFERENCES creditors (id),
  -- A quote to someone who is not a creditor yet: { name, address, siren, signer }.
  prospect jsonb CHECK (prospect IS NULL OR jsonb_typeof(prospect) = 'object'),
  lines jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) <= 100),
  terms jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(terms) = 'array' AND jsonb_array_length(terms) <= 50),
  -- A contract: from when, for how long, renewed or not, and the notice; read from its terms by the API.
  starts_on date,
  term_months integer CHECK (term_months BETWEEN 1 AND 120),
  renewable boolean,
  notice_months integer CHECK (notice_months BETWEEN 0 AND 24),
  net_cents bigint,
  vat_cents bigint,
  gross_cents bigint,
  issued_on date,
  valid_until date,
  snapshot jsonb,
  -- The answer of the client, noted by hand once: ACCEPTED or REFUSED for a quote, SIGNED for a contract.
  decision text CHECK (decision IN ('ACCEPTED', 'REFUSED', 'SIGNED')),
  decided_on date,
  decided_by uuid REFERENCES users (id),
  decided_for_id uuid REFERENCES users (id),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT commercial_documents_template CHECK (
    (kind = 'QUOTE' AND template_id IN ('amiable', 'judiciaire', 'audit'))
    OR (kind = 'CONTRACT' AND template_id IN ('convention', 'avenant', 'mandat'))),
  CONSTRAINT commercial_documents_client CHECK (
    (creditor_id IS NOT NULL AND prospect IS NULL) OR (kind = 'QUOTE' AND creditor_id IS NULL AND prospect IS NOT NULL)),
  CONSTRAINT commercial_documents_issued CHECK (
    (number IS NULL AND issued_on IS NULL AND snapshot IS NULL AND decision IS NULL)
    OR (number IS NOT NULL AND issued_on IS NOT NULL AND snapshot IS NOT NULL AND (
      (kind = 'QUOTE' AND number LIKE 'DE-%' AND net_cents > 0 AND vat_cents >= 0 AND gross_cents = net_cents + vat_cents AND valid_until = issued_on + 30)
      OR (kind = 'CONTRACT' AND number LIKE 'CT-%' AND starts_on IS NOT NULL AND term_months IS NOT NULL AND renewable IS NOT NULL AND notice_months IS NOT NULL)))),
  CONSTRAINT commercial_documents_decision CHECK (
    (decision IS NULL AND decided_on IS NULL AND decided_by IS NULL AND decided_for_id IS NULL)
    OR (decision IS NOT NULL AND decided_on >= issued_on AND decided_by IS NOT NULL
      AND ((kind = 'QUOTE' AND decision IN ('ACCEPTED', 'REFUSED')) OR (kind = 'CONTRACT' AND decision = 'SIGNED'))))
);
CREATE INDEX commercial_documents_author ON commercial_documents (created_by, updated_at DESC);
CREATE INDEX commercial_documents_issued ON commercial_documents (kind, issued_on DESC);

-- Issued, a document never changes: only its answer is noted, once.
CREATE FUNCTION app.keep_commercial_issued() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.number IS NOT NULL AND (OLD.decision IS NOT NULL
    OR (to_jsonb(NEW) - ARRAY['decision', 'decided_on', 'decided_by', 'decided_for_id']) <> (to_jsonb(OLD) - ARRAY['decision', 'decided_on', 'decided_by', 'decided_for_id'])) THEN
    RAISE EXCEPTION 'issued document: %', OLD.number USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.keep_commercial_issued() FROM PUBLIC;
CREATE TRIGGER keep_issued BEFORE UPDATE ON commercial_documents FOR EACH ROW EXECUTE FUNCTION app.keep_commercial_issued();

CALL app.secure('commercial_documents');
-- A draft is its author's alone; an issued document is the billing's, read by all who read it.
CREATE POLICY definer_own ON commercial_documents TO legarec_definer
  USING (number IS NOT NULL OR created_by = (SELECT app.user_id())) WITH CHECK (number IS NOT NULL OR created_by = (SELECT app.user_id()));
GRANT SELECT, INSERT, DELETE,
  UPDATE (template_id, creditor_id, prospect, lines, terms, updated_at, decision, decided_on, decided_by, decided_for_id) ON commercial_documents TO legarec_definer;
-- Drafts left aside, 30 days after their last change; a quote not accepted, 3 years after its issuance; the others, 10
-- years after the end of the year of their issuance (maintenance).
CREATE POLICY retention_purge ON commercial_documents FOR DELETE TO legarec_retention USING (
  (number IS NULL AND updated_at < now() - interval '30 days')
  OR (kind = 'QUOTE' AND decision IS DISTINCT FROM 'ACCEPTED' AND issued_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '3 years')
  OR (issued_on < make_date(extract(year FROM now() AT TIME ZONE 'Europe/Paris')::integer - 10, 1, 1)));
CREATE POLICY retention_read ON commercial_documents FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, kind, number, decision, issued_on, updated_at), DELETE ON commercial_documents TO legarec_retention;

-- The signer of a creditor, kept with the document: its main contact.
GRANT SELECT (name, title, is_main) ON creditor_contacts TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What may be saved or issued, checked the same way for both: refused (22023) when the shape is off, LG404 when the
-- creditor is unknown or ended.
CREATE FUNCTION app.check_commercial(kind text, template text, creditor uuid, prospect jsonb, lines jsonb, terms jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF kind IS NULL OR kind NOT IN ('QUOTE', 'CONTRACT')
    OR (kind = 'QUOTE' AND template NOT IN ('amiable', 'judiciaire', 'audit')) OR (kind = 'CONTRACT' AND template NOT IN ('convention', 'avenant', 'mandat'))
    OR template IS NULL
    OR jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) > 100
    OR jsonb_typeof(terms) IS DISTINCT FROM 'array' OR jsonb_array_length(terms) > 50
    OR (creditor IS NULL) = (prospect IS NULL) OR (kind = 'CONTRACT' AND creditor IS NULL) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF prospect IS NOT NULL AND (jsonb_typeof(prospect) <> 'object'
    OR jsonb_typeof(prospect -> 'name') IS DISTINCT FROM 'string' OR length(btrim(prospect ->> 'name')) NOT BETWEEN 1 AND 200
    OR jsonb_typeof(prospect -> 'address') IS DISTINCT FROM 'string' OR length(prospect ->> 'address') > 300
    OR jsonb_typeof(prospect -> 'signer') IS DISTINCT FROM 'string' OR length(prospect ->> 'signer') > 200
    OR (prospect -> 'siren' IS NOT NULL AND jsonb_typeof(prospect -> 'siren') <> 'null' AND (prospect ->> 'siren') !~ '^[0-9]{9}$')) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF creditor IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.creditors c WHERE c.id = creditor AND c.status = 'ACTIVE') THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;

-- Saves a draft of quote or contract (a new one when `draft` is null): its author's alone. Nothing is numbered.
CREATE FUNCTION app.save_commercial_draft(draft uuid, kind text, template text, creditor uuid, prospect jsonb, lines jsonb, terms jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  saved uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM app.check_commercial(kind, template, creditor, prospect, lines, terms);
  IF draft IS NULL THEN
    INSERT INTO public.commercial_documents (kind, template_id, creditor_id, prospect, lines, terms, created_by, on_behalf_of_id)
    VALUES (kind, template, creditor, prospect, lines, terms, app.user_id(), app.on_behalf_of()) RETURNING id INTO saved;
  ELSE
    UPDATE public.commercial_documents d SET template_id = template, creditor_id = creditor, prospect = save_commercial_draft.prospect,
      lines = save_commercial_draft.lines, terms = save_commercial_draft.terms, updated_at = now()
    WHERE d.id = draft AND d.number IS NULL AND d.kind = save_commercial_draft.kind RETURNING d.id INTO saved;
    IF saved IS NULL THEN
      PERFORM app.refuse('LG404');
    END IF;
  END IF;
  PERFORM app.log('COMMERCIAL_DRAFT_SAVED', 'commercial_document', saved, '{}'::jsonb);
  RETURN saved;
END
$$;

-- « Supprimer » a draft of the billing, whichever it is: of invoice, of quote or of contract. Its author's only.
CREATE FUNCTION app.delete_billing_draft(draft uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  DELETE FROM public.commercial_documents d WHERE d.id = draft AND d.number IS NULL;
  IF FOUND THEN
    PERFORM app.log('COMMERCIAL_DRAFT_DELETED', 'commercial_document', draft, '{}'::jsonb);
    RETURN;
  END IF;
  PERFORM app.delete_invoice_draft(draft);
END
$$;

-- The issuance: refused (LG409) when the total with tax of a quote is not the one confirmed, or the draft is gone since.
-- The client and the firm as they are today are kept with it.
CREATE FUNCTION app.issue_commercial(draft uuid, kind text, template text, creditor uuid, prospect jsonb, lines jsonb, terms jsonb,
  starts date, months integer, renewed boolean, notice integer, expected_gross bigint, firm jsonb)
RETURNS TABLE (document uuid, document_number text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  made uuid := app.uuid_v7();
  numbered record;
  net bigint;
  vat bigint;
  client jsonb;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM app.check_commercial(kind, template, creditor, prospect, lines, terms);
  IF jsonb_typeof(firm) IS DISTINCT FROM 'object'
    OR (kind = 'CONTRACT' AND (starts IS NULL OR months NOT BETWEEN 1 AND 120 OR renewed IS NULL OR notice NOT BETWEEN 0 AND 24 OR jsonb_array_length(terms) = 0)) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF draft IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.commercial_documents d WHERE d.id = draft AND d.number IS NULL AND d.kind = issue_commercial.kind) THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF kind = 'QUOTE' THEN
    SELECT sum(l.net_cents), sum(l.vat_cents) INTO net, vat FROM app.invoice_lines(lines) l;
    IF net + vat IS DISTINCT FROM expected_gross THEN
      PERFORM app.refuse('LG409');
    END IF;
  END IF;
  client := CASE WHEN creditor IS NULL THEN jsonb_build_object('name', prospect ->> 'name', 'legalName', prospect ->> 'name', 'address', prospect ->> 'address',
      'siren', nullif(prospect ->> 'siren', ''), 'signer', prospect ->> 'signer', 'prospect', true)
    ELSE (SELECT jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name), 'address', c.address, 'postalCode', c.postal_code,
      'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number,
      'signer', (SELECT concat_ws(', ', k.name, nullif(k.title, '')) FROM public.creditor_contacts k WHERE k.creditor_id = c.id AND k.is_main LIMIT 1))
      FROM public.creditors c WHERE c.id = creditor) END;
  SELECT * INTO numbered FROM app.next_number(kind);
  document := made;
  document_number := CASE kind WHEN 'QUOTE' THEN 'DE-' ELSE 'CT-' END || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0');
  INSERT INTO public.commercial_documents (id, kind, template_id, number, creditor_id, prospect, lines, terms, starts_on, term_months, renewable, notice_months,
    net_cents, vat_cents, gross_cents, issued_on, valid_until, snapshot, created_by, on_behalf_of_id)
  VALUES (made, kind, template, document_number, creditor, prospect, CASE WHEN kind = 'QUOTE' THEN lines ELSE '[]' END, CASE WHEN kind = 'CONTRACT' THEN terms ELSE '[]' END,
    CASE WHEN kind = 'CONTRACT' THEN starts END, CASE WHEN kind = 'CONTRACT' THEN months END, CASE WHEN kind = 'CONTRACT' THEN renewed END,
    CASE WHEN kind = 'CONTRACT' THEN notice END, net, vat, net + vat, today, CASE WHEN kind = 'QUOTE' THEN today + 30 END,
    jsonb_build_object('firm', firm, 'client', client), app.user_id(), app.on_behalf_of());
  IF draft IS NOT NULL THEN
    DELETE FROM public.commercial_documents d WHERE d.id = draft AND d.number IS NULL;
  END IF;
  PERFORM app.log(CASE kind WHEN 'QUOTE' THEN 'QUOTE_ISSUED' ELSE 'CONTRACT_ISSUED' END, 'commercial_document', made, '{}'::jsonb);
  RETURN NEXT;
END
$$;

-- The answer of the client, noted by hand once: a quote accepted within its validity, or refused; a contract signed, the
-- day of its second signature. Between its issuance and today; LG409 when it was noted already.
CREATE FUNCTION app.decide_commercial(target uuid, answer text, answered date) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target_row record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.id, d.kind, d.issued_on, d.valid_until, d.decision INTO target_row FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF answer IS NULL OR answered IS NULL OR answered < target_row.issued_on OR answered > (now() AT TIME ZONE 'Europe/Paris')::date
    OR (target_row.kind = 'QUOTE' AND answer NOT IN ('ACCEPTED', 'REFUSED')) OR (target_row.kind = 'CONTRACT' AND answer <> 'SIGNED')
    OR (answer = 'ACCEPTED' AND answered > target_row.valid_until) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF target_row.decision IS NOT NULL THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.commercial_documents d SET decision = answer, decided_on = answered, decided_by = app.user_id(), decided_for_id = app.on_behalf_of() WHERE d.id = target;
  PERFORM app.log(CASE target_row.kind WHEN 'QUOTE' THEN 'QUOTE_DECIDED' ELSE 'CONTRACT_SIGNED' END, 'commercial_document', target, '{}'::jsonb);
END
$$;

-- What « Facturation » shows of the quotes and contracts: those issued, the drafts of the caller, the next numbers.
CREATE FUNCTION app.commercial_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  this_year integer := extract(year FROM (now() AT TIME ZONE 'Europe/Paris'));
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'documents', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'templateId', d.template_id, 'number', d.number, 'creditorId', d.creditor_id,
          'client', d.snapshot -> 'client', 'issuedOn', d.issued_on, 'validUntil', d.valid_until, 'gross', d.gross_cents, 'startsOn', d.starts_on,
          'termMonths', d.term_months, 'renewable', d.renewable, 'noticeMonths', d.notice_months, 'decision', d.decision, 'decidedOn', d.decided_on)
        ORDER BY d.issued_on DESC, d.number DESC)
      FROM (SELECT * FROM public.commercial_documents x WHERE x.number IS NOT NULL ORDER BY x.issued_on DESC, x.number DESC LIMIT 500) d), '[]'),
    'drafts', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'kind', r.kind, 'templateId', r.template_id, 'creditorId', r.creditor_id, 'prospect', r.prospect,
          'lines', r.lines, 'terms', r.terms, 'updatedAt', r.updated_at)
        ORDER BY r.updated_at DESC)
      FROM (SELECT * FROM public.commercial_documents x WHERE x.number IS NULL ORDER BY x.updated_at DESC LIMIT 100) r), '[]'),
    'nextQuote', 'DE-' || this_year || '-' || lpad((coalesce((SELECT s.last_value FROM public.number_sequences s WHERE s.kind = 'QUOTE' AND s.year = this_year), 0) + 1)::text, 4, '0'),
    'nextContract', 'CT-' || this_year || '-' || lpad((coalesce((SELECT s.last_value FROM public.number_sequences s WHERE s.kind = 'CONTRACT' AND s.year = this_year), 0) + 1)::text, 4, '0')
  );
END
$$;

REVOKE ALL ON FUNCTION app.check_commercial(text, text, uuid, jsonb, jsonb, jsonb), app.save_commercial_draft(uuid, text, text, uuid, jsonb, jsonb, jsonb),
  app.delete_billing_draft(uuid), app.issue_commercial(uuid, text, text, uuid, jsonb, jsonb, jsonb, date, integer, boolean, integer, bigint, jsonb),
  app.decide_commercial(uuid, text, date), app.commercial_overview() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.save_commercial_draft(uuid, text, text, uuid, jsonb, jsonb, jsonb), app.delete_billing_draft(uuid),
  app.issue_commercial(uuid, text, text, uuid, jsonb, jsonb, jsonb, date, integer, boolean, integer, bigint, jsonb),
  app.decide_commercial(uuid, text, date), app.commercial_overview() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
