-- Modèles de facture, de devis, de contrat, d'avoir et de lettre recommandée ajoutés par le cabinet (demande de l'utilisateur du
-- 24/12/2026 : « Améliorer ajout de modèle Facture, Devis, Contrat et Avoir en plus de Courrier, LRAR, E-mail, SMS »).
--   * Un modèle ajouté sert dans Facturation une fois une version publiée, tant qu'il n'est ni masqué ni supprimé
--     (app.own_billing_template) ; un brouillon garde son modèle, revérifié à l'émission.
--   * Le document émis garde la version en service de ce modèle, comme avec ceux du catalogue (question 458) : rien ne change
--     pour les documents déjà émis.
--   * Un avoir s'imprime toujours avec le modèle de la facture qu'il corrige, sauf si un modèle d'avoir du cabinet est choisi.

ALTER TABLE custom_templates DROP CONSTRAINT custom_templates_kind_check;
ALTER TABLE custom_templates ADD CONSTRAINT custom_templates_kind_check
  CHECK (kind IN ('LETTER', 'REGISTERED_LETTER', 'EMAIL', 'SMS', 'INVOICE', 'QUOTE', 'CONTRACT', 'CREDIT_NOTE'));
ALTER TABLE invoice_drafts DROP CONSTRAINT invoice_drafts_template_id_check;
ALTER TABLE invoice_drafts ADD CONSTRAINT invoice_drafts_template_id_check CHECK (template_id IN ('frais', 'forfait') OR template_id ~ '^perso-[0-9a-f]{12}$');
ALTER TABLE commercial_documents DROP CONSTRAINT commercial_documents_template;
ALTER TABLE commercial_documents ADD CONSTRAINT commercial_documents_template CHECK (
  (kind = 'QUOTE' AND template_id IN ('amiable', 'judiciaire', 'audit'))
  OR (kind = 'CONTRACT' AND template_id IN ('convention', 'avenant', 'mandat'))
  OR template_id ~ '^perso-[0-9a-f]{12}$');
-- NULL: the template of the invoice it corrects.
ALTER TABLE credit_note_drafts ADD COLUMN template_id text CHECK (template_id ~ '^perso-[0-9a-f]{12}$');
GRANT UPDATE (template_id) ON credit_note_drafts TO legarec_definer;

-- As in 20261214100000_billing_template_versions, a template of the firm kept by its own code.
CREATE OR REPLACE FUNCTION app.pin_commercial_template() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Issued (a number), never a draft.
  IF NEW.number IS NOT NULL AND NEW.template_version_id IS NULL THEN
    NEW.template_version_id := (SELECT v.id FROM public.template_versions v
      WHERE v.template_code = CASE WHEN NEW.template_id ~ '^perso-[0-9a-f]{12}$' THEN NEW.template_id WHEN NEW.kind = 'QUOTE' THEN 'dev-amiable' ELSE 'con-convention' END AND v.state = 'PUBLISHED');
  END IF;
  RETURN NEW;
END
$$;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- A template of the firm offered in Facturation: of that kind, neither removed nor hidden, with a version published.
CREATE FUNCTION app.own_billing_template(wanted_code text, wanted_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.custom_templates t
    WHERE t.code = wanted_code AND t.kind = wanted_kind AND t.removed_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM public.hidden_templates h WHERE h.code = t.code)
      AND app.template_in_service(t.code) IS NOT NULL)
$$;
REVOKE ALL ON FUNCTION app.own_billing_template(text, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION app.save_invoice_draft(draft uuid, template text, creditor uuid, lines jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  saved uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF template IS NULL OR (template NOT IN ('frais', 'forfait') AND template !~ '^perso-[0-9a-f]{12}$') OR jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) > 100 THEN
    PERFORM app.refuse('22023');
  END IF;
  IF template ~ '^perso-[0-9a-f]{12}$' AND NOT app.own_billing_template(template, 'INVOICE') THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.creditors c WHERE c.id = creditor AND c.status = 'ACTIVE') THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF draft IS NULL THEN
    INSERT INTO public.invoice_drafts (template_id, creditor_id, lines, created_by, on_behalf_of_id)
    VALUES (template, creditor, lines, app.user_id(), app.on_behalf_of()) RETURNING id INTO saved;
  ELSE
    UPDATE public.invoice_drafts d SET template_id = template, creditor_id = creditor, lines = save_invoice_draft.lines, updated_at = now()
    WHERE d.id = draft RETURNING d.id INTO saved;
    IF saved IS NULL THEN
      PERFORM app.refuse('LG404');
    END IF;
  END IF;
  PERFORM app.log('INVOICE_DRAFT_SAVED', 'invoice_draft', saved, '{}'::jsonb);
  RETURN saved;
END
$$;
CREATE OR REPLACE FUNCTION app.issue_invoice(draft uuid, template text, creditor uuid, lines jsonb, expected_gross bigint, firm jsonb)
RETURNS TABLE (invoice uuid, invoice_number text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  made uuid := app.uuid_v7();
  issued jsonb;
  numbered record;
  net bigint;
  vat bigint;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF template IS NULL OR (template NOT IN ('frais', 'forfait') AND template !~ '^perso-[0-9a-f]{12}$') OR jsonb_typeof(firm) IS DISTINCT FROM 'object' THEN
    PERFORM app.refuse('22023');
  END IF;
  IF template ~ '^perso-[0-9a-f]{12}$' AND NOT app.own_billing_template(template, 'INVOICE') THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.creditors c WHERE c.id = creditor AND c.status = 'ACTIVE') THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF draft IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.invoice_drafts d WHERE d.id = draft) THEN
    PERFORM app.refuse('LG409');
  END IF;
  issued := (SELECT jsonb_agg(to_jsonb(l)) FROM app.invoice_lines(lines) l);
  SELECT sum(l.net_cents), sum(l.vat_cents) INTO net, vat FROM jsonb_to_recordset(issued) AS l (net_cents bigint, vat_cents bigint);
  IF net + vat IS DISTINCT FROM expected_gross THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT * INTO numbered FROM app.next_number('INVOICE');
  invoice := made;
  invoice_number := 'FA-' || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0');
  INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, due_on, net_cents, vat_cents, gross_cents, template_version_id, snapshot,
    created_by, on_behalf_of_id)
  VALUES (made, 'INVOICE', invoice_number, creditor, today, today + 30, net, vat, net + vat, 
    app.template_in_service(CASE WHEN template ~ '^perso-[0-9a-f]{12}$' THEN template ELSE 'fac-' || template END),
    jsonb_build_object('firm', firm, 'client', (SELECT jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name),
      'address', c.address, 'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number) FROM public.creditors c WHERE c.id = creditor)),
    app.user_id(), app.on_behalf_of());
  INSERT INTO public.billing_lines (document_id, label, net_cents, vat_cents, gross_cents)
  SELECT made, l.label, l.net_cents, l.vat_cents, l.net_cents + l.vat_cents
  FROM jsonb_to_recordset(issued) AS l (line_no integer, label text, net_cents bigint, vat_cents bigint) ORDER BY l.line_no;
  IF draft IS NOT NULL THEN
    DELETE FROM public.invoice_drafts d WHERE d.id = draft;
  END IF;
  PERFORM app.log('INVOICE_ISSUED', 'billing_document', made, '{}'::jsonb);
  RETURN NEXT;
END
$$;
CREATE OR REPLACE FUNCTION app.check_commercial(kind text, template text, creditor uuid, prospect jsonb, lines jsonb, terms jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF kind IS NULL OR kind NOT IN ('QUOTE', 'CONTRACT')
    OR (template !~ '^perso-[0-9a-f]{12}$' AND ((kind = 'QUOTE' AND template NOT IN ('amiable', 'judiciaire', 'audit')) OR (kind = 'CONTRACT' AND template NOT IN ('convention', 'avenant', 'mandat'))))
    OR template IS NULL
    OR jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) > 100
    OR jsonb_typeof(terms) IS DISTINCT FROM 'array' OR jsonb_array_length(terms) > 50
    OR (creditor IS NULL) = (prospect IS NULL) OR (kind = 'CONTRACT' AND creditor IS NULL) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF template ~ '^perso-[0-9a-f]{12}$' AND NOT app.own_billing_template(template, kind) THEN
    PERFORM app.refuse('LG409');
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
-- The name of a template of the firm, removed since or not: what its document is about.
CREATE OR REPLACE FUNCTION app.commercial_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  this_year integer := extract(year FROM (now() AT TIME ZONE 'Europe/Paris'));
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'documents', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'templateId', d.template_id, 'topic', (SELECT t.name FROM public.custom_templates t WHERE t.code = d.template_id),
          'number', d.number, 'creditorId', d.creditor_id,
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
CREATE OR REPLACE FUNCTION app.commercial_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT ((app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE')) OR (app.actor_kind() = 'SYSTEM' AND app.setting('job') = 'billing-freeze')) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'templateId', d.template_id, 'topic', (SELECT t.name FROM public.custom_templates t WHERE t.code = d.template_id),
        'number', d.number, 'issuedOn', d.issued_on,
        'validUntil', d.valid_until, 'net', d.net_cents, 'vat', d.vat_cents, 'gross', d.gross_cents, 'snapshot', d.snapshot, 'terms', d.terms,
        'decision', d.decision, 'decidedOn', d.decided_on, 'creditorId', d.creditor_id,
        'lines', CASE WHEN d.kind = 'QUOTE' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents,
          'gross', l.net_cents + l.vat_cents) ORDER BY l.line_no), '[]') FROM app.invoice_lines(d.lines) l) ELSE '[]' END,
        'template', app.kept_template(d.template_version_id))
    FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL);
END
$$;
CREATE OR REPLACE FUNCTION app.credit_notes() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  this_year integer := extract(year FROM now() AT TIME ZONE 'Europe/Paris');
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'invoices', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'issuedOn', d.issued_on, 'creditorId', d.creditor_id, 'net', d.net_cents,
          'vat', d.vat_cents, 'gross', d.gross_cents, 'left', d.left_cents, 'settledOn', app.invoice_settled_on(d.id),
          'credited', (SELECT count(*) FROM public.billing_documents c WHERE c.corrected_id = d.id),
          'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'label', l.label, 'net', l.net_cents, 'vat', l.vat_cents, 'leftNet', l.left_net_cents,
            'leftVat', l.left_vat_cents)), '[]') FROM app.invoice_lines_left(d.id) l))
        ORDER BY d.issued_on DESC, d.number DESC)
      FROM (SELECT * FROM (SELECT i.*, app.invoice_left(i.id) AS left_cents FROM public.billing_documents i WHERE i.kind = 'INVOICE') o
        WHERE o.left_cents > 0 ORDER BY o.issued_on DESC, o.number DESC LIMIT 500) d), '[]'),
    'items', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'number', c.number, 'issuedOn', c.issued_on, 'creditorId', c.creditor_id, 'invoiceId', i.id,
          'invoice', i.number, 'invoiceIssuedOn', i.issued_on, 'invoiceLeft', app.invoice_left(i.id), 'scope', c.scope, 'net', c.net_cents, 'vat', c.vat_cents,
          'gross', c.gross_cents, 'reason', c.reason, 'followUp', c.follow_up,
          'remittedOn', (SELECT coalesce(b.paid_on, (b.validated_at AT TIME ZONE 'Europe/Paris')::date) FROM public.credit_note_refunds f
            JOIN public.remittances r ON r.id = f.remittance_id JOIN public.remittance_batches b ON b.id = r.batch_id WHERE f.credit_note_id = c.id))
        ORDER BY c.number DESC)
      FROM (SELECT * FROM public.billing_documents x WHERE x.kind = 'CREDIT_NOTE' ORDER BY x.number DESC LIMIT 500) c
      JOIN public.billing_documents i ON i.id = c.corrected_id), '[]'),
    'drafts', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'invoiceId', r.invoice_id, 'invoice', i.number, 'creditorId', i.creditor_id, 'scope', r.scope,
          'lines', r.lines, 'reason', r.reason, 'followUp', r.follow_up, 'templateId', r.template_id, 'updatedAt', r.updated_at) ORDER BY r.updated_at DESC)
      FROM (SELECT * FROM public.credit_note_drafts x ORDER BY x.updated_at DESC LIMIT 100) r JOIN public.billing_documents i ON i.id = r.invoice_id), '[]'),
    'nextNumber', 'AV-' || this_year || '-' || lpad((coalesce((SELECT s.last_value FROM public.number_sequences s WHERE s.kind = 'CREDIT_NOTE' AND s.year = this_year), 0) + 1)::text, 4, '0')
  );
END
$$;
-- One more parameter each: the template of the firm the credit note prints with, NULL for that of the invoice.
DROP FUNCTION app.save_credit_note_draft(uuid, uuid, credit_note_scope, jsonb, text, credit_note_follow_up);
DROP FUNCTION app.issue_credit_note(uuid, credit_note_scope, jsonb, text, credit_note_follow_up, bigint, uuid, jsonb);
CREATE FUNCTION app.save_credit_note_draft(draft uuid, invoice uuid, wanted_scope credit_note_scope, lines jsonb, reason text, follow credit_note_follow_up, template text)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  saved uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  IF app.invoice_left(invoice) IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF reason IS NULL OR length(reason) > 1000 THEN
    PERFORM app.refuse('22023');
  END IF;
  IF template IS NOT NULL AND NOT app.own_billing_template(template, 'CREDIT_NOTE') THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.check_credit_lines(invoice, lines);
  IF draft IS NULL THEN
    INSERT INTO public.credit_note_drafts (invoice_id, scope, lines, reason, follow_up, template_id, created_by, on_behalf_of_id)
    VALUES (invoice, wanted_scope, lines, btrim(reason), follow, template, app.user_id(), app.on_behalf_of()) RETURNING id INTO saved;
    PERFORM app.log('CREDIT_NOTE_DRAFT_SAVED', 'credit_note_draft', saved, '{}'::jsonb);
  ELSE
    UPDATE public.credit_note_drafts d SET scope = wanted_scope, lines = save_credit_note_draft.lines, reason = btrim(save_credit_note_draft.reason),
      follow_up = follow, template_id = template, updated_at = now()
    WHERE d.id = draft AND d.invoice_id = invoice RETURNING d.id INTO saved;
    IF saved IS NULL THEN
      PERFORM app.refuse('LG404');
    END IF;
  END IF;
  RETURN saved;
END
$$;
CREATE FUNCTION app.issue_credit_note(invoice uuid, wanted_scope credit_note_scope, lines jsonb, reason text, follow credit_note_follow_up,
  expected_left bigint, draft uuid, firm jsonb, template text) RETURNS TABLE (credit_note uuid, credit_number text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  made uuid := app.uuid_v7();
  credited jsonb;
  owner uuid;
  left_cents bigint;
  numbered record;
  net bigint;
  vat bigint;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF reason IS NULL OR length(btrim(reason)) NOT BETWEEN 1 AND 1000 OR follow IS NULL OR wanted_scope IS NULL OR jsonb_typeof(firm) IS DISTINCT FROM 'object' THEN
    PERFORM app.refuse('22023');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  SELECT d.creditor_id INTO owner FROM public.billing_documents d WHERE d.id = invoice AND d.kind = 'INVOICE';
  IF owner IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  left_cents := app.invoice_left(invoice);
  IF left_cents IS DISTINCT FROM expected_left OR left_cents <= 0 THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- A draft of another invoice, or one deleted since: what was shown is no longer what would be issued.
  IF draft IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.credit_note_drafts d WHERE d.id = draft AND d.invoice_id = invoice) THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- The reason is printed and kept 10 years: the reference of a case, never the name of a debtor. Only the debtors of the
  -- cases the caller may read are looked for, so that the refusal tells nothing more.
  IF EXISTS (SELECT 1 FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
    WHERE c.creditor_id = owner AND d.anonymized_at IS NULL AND app.can_read_case(c.officer_id) AND length(app.plain_name(d.name)) >= 4
      AND position(app.plain_name(d.name) IN app.plain_name(reason)) > 0) THEN
    PERFORM app.refuse('LG422');
  END IF;
  -- Settled: given back with the next remittance or by a transfer; not settled: deducted from the invoice (V2).
  IF (app.invoice_settled_on(invoice) IS NOT NULL) <> (follow IN ('NEXT_REMITTANCE', 'TRANSFER')) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF template IS NOT NULL AND NOT app.own_billing_template(template, 'CREDIT_NOTE') THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.check_credit_lines(invoice, lines);
  credited := (
    SELECT coalesce(jsonb_agg(jsonb_build_object('line_id', l.id, 'label', l.label, 'net_cents', w.net,
      'vat_cents', CASE WHEN w.net = l.left_net_cents THEN l.left_vat_cents WHEN l.net_cents = 0 THEN 0
        ELSE least(round(w.net::numeric * l.vat_cents / l.net_cents)::bigint, l.left_vat_cents) END,
      'left_net', l.left_net_cents, 'left_vat', l.left_vat_cents)), '[]')
    FROM app.invoice_lines_left(invoice) l
    CROSS JOIN LATERAL (
      SELECT CASE WHEN wanted_scope = 'TOTAL' THEN l.left_net_cents
        ELSE coalesce((SELECT x.net_cents FROM jsonb_to_recordset(lines) AS x (line_id uuid, net_cents bigint) WHERE x.line_id = l.id), 0) END AS net
    ) w
    WHERE w.net > 0 OR (wanted_scope = 'TOTAL' AND l.left_vat_cents > 0));
  IF EXISTS (SELECT 1 FROM jsonb_to_recordset(credited) AS c (net_cents bigint, vat_cents bigint, left_net bigint, left_vat bigint)
    WHERE c.net_cents > c.left_net OR c.vat_cents > c.left_vat) THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT coalesce(sum(c.net_cents), 0), coalesce(sum(c.vat_cents), 0) INTO net, vat FROM jsonb_to_recordset(credited) AS c (net_cents bigint, vat_cents bigint);
  IF net + vat <= 0 OR net + vat > left_cents THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT * INTO numbered FROM app.next_number('CREDIT_NOTE');
  credit_note := made;
  credit_number := 'AV-' || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0');
  INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, corrected_id, reason, scope, follow_up,
    template_version_id, snapshot, created_by, on_behalf_of_id)
  VALUES (made, 'CREDIT_NOTE', credit_number, owner, (now() AT TIME ZONE 'Europe/Paris')::date,
    net, vat, net + vat, invoice, btrim(reason), (CASE WHEN net + vat = left_cents THEN 'TOTAL' ELSE 'PARTIAL' END)::credit_note_scope, follow,
    CASE WHEN template IS NOT NULL THEN app.template_in_service(template) END, jsonb_build_object('firm', firm, 'client', (SELECT jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name),
      'address', c.address, 'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number) FROM public.creditors c WHERE c.id = owner)),
    app.user_id(), app.on_behalf_of());
  INSERT INTO public.billing_lines (document_id, label, net_cents, vat_cents, gross_cents, corrected_line_id)
  SELECT made, c.label, c.net_cents, c.vat_cents, c.net_cents + c.vat_cents, c.line_id
  FROM jsonb_to_recordset(credited) AS c (line_id uuid, label text, net_cents bigint, vat_cents bigint);
  IF follow = 'NEXT_REMITTANCE' THEN
    INSERT INTO public.credit_note_refunds (credit_note_id, creditor_id, amount_cents) VALUES (made, owner, net + vat);
  END IF;
  IF draft IS NOT NULL THEN
    DELETE FROM public.credit_note_drafts d WHERE d.id = draft AND d.invoice_id = invoice;
  END IF;
  PERFORM app.log('CREDIT_NOTE_ISSUED', 'billing_document', made, '{}'::jsonb);
  RETURN NEXT;
END
$$;
REVOKE ALL ON FUNCTION app.save_credit_note_draft(uuid, uuid, credit_note_scope, jsonb, text, credit_note_follow_up, text),
  app.issue_credit_note(uuid, credit_note_scope, jsonb, text, credit_note_follow_up, bigint, uuid, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.save_credit_note_draft(uuid, uuid, credit_note_scope, jsonb, text, credit_note_follow_up, text),
  app.issue_credit_note(uuid, credit_note_scope, jsonb, text, credit_note_follow_up, bigint, uuid, jsonb, text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
