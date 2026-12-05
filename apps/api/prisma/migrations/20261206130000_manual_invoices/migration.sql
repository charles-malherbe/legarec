-- Factures saisies à la main (lot S, question 298, réponse du cabinet « factures à la main seulement » ; devis et contrats
-- restent fermés, question 196). « + Créer depuis un modèle › Facture », modèles « Refacturation de frais de procédure » et
-- « Facture forfaitaire » : la facture de commission ne se fait que par la validation des reversements.
--   * Brouillon sans numéro, à son auteur seul (comme ceux des avoirs, question 172), effacé 30 jours après sa dernière
--     modification ou à l'émission.
--   * Émission confirmée : numéro FA- de la même suite, lignes et totaux calculés ici (TVA 20 % arrondie sur le total,
--     répartie sur les lignes), client et cabinet figés à l'émission, échéance à 30 jours ; plus rien ne change (un avoir
--     corrige, question 69).
--   * Règlement noté à la main, une fois : date et mode (chèque ou virement), pour ce qui reste dû après les avoirs.

ALTER TABLE billing_documents ADD COLUMN due_on date;
-- A commission invoice is settled by its remittance and has no due day; an invoice typed by hand has one, after its issuance.
ALTER TABLE billing_documents ADD CONSTRAINT billing_documents_due CHECK (due_on IS NULL OR (kind = 'INVOICE' AND due_on >= issued_on));

CREATE TABLE invoice_drafts (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  template_id text NOT NULL CHECK (template_id IN ('frais', 'forfait')),
  creditor_id uuid NOT NULL REFERENCES creditors (id),
  lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) <= 100),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX invoice_drafts_author ON invoice_drafts (created_by, updated_at DESC);

-- What settled an invoice typed by hand: once, never changed.
CREATE TABLE invoice_settlements (
  invoice_id uuid PRIMARY KEY REFERENCES billing_documents (id),
  paid_on date NOT NULL,
  method payment_method NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  recorded_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);

CALL app.secure('invoice_drafts');
CALL app.secure('invoice_settlements');
-- A draft is its author's alone: the functions of the definer see those of the caller only.
CREATE POLICY definer_own ON invoice_drafts TO legarec_definer
  USING (created_by = (SELECT app.user_id())) WITH CHECK (created_by = (SELECT app.user_id()));
CREATE POLICY definer_all ON invoice_settlements TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE (template_id, creditor_id, lines, updated_at), DELETE ON invoice_drafts TO legarec_definer;
GRANT SELECT, INSERT ON invoice_settlements TO legarec_definer;
-- Drafts left aside: 30 days after their last change (maintenance, as those of the credit notes).
CREATE POLICY retention_purge ON invoice_drafts FOR DELETE TO legarec_retention USING (updated_at < now() - interval '30 days');
CREATE POLICY retention_read ON invoice_drafts FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, updated_at), DELETE ON invoice_drafts TO legarec_retention;
-- The forgetter removes a settlement with its invoice, 10 years after (20261126200000_accounting_retention).
CREATE POLICY forgetter_all ON invoice_settlements TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (invoice_id), DELETE ON invoice_settlements TO legarec_forgetter;
GRANT SELECT (status, legal_name, address, postal_code, city, siren, vat_number) ON creditors TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Settled: retained from a remittance (R1, R8), the day of that remittance; or, typed by hand, the day noted.
CREATE OR REPLACE FUNCTION app.invoice_settled_on(invoice uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(
    (SELECT coalesce(b.paid_on, (b.validated_at AT TIME ZONE 'Europe/Paris')::date)
     FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id
     WHERE r.invoice_id = invoice AND r.state IN ('READY', 'PAID') LIMIT 1),
    (SELECT s.paid_on FROM public.invoice_settlements s WHERE s.invoice_id = invoice))
$$;

-- Lines as typed: [{ "label": …, "quantity": …, "unit_cents": … }]; each one a line of the invoice, its label with the
-- quantity when it is not 1. The VAT, 20 %, is rounded on the total (as the screen shows it) and spread on the lines, the
-- last one taking what rounding leaves. Refused (22023) when something is off; the total before tax must be above 0.
CREATE FUNCTION app.invoice_lines(lines jsonb) RETURNS TABLE (line_no integer, label text, net_cents bigint, vat_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  typed jsonb;
  total bigint;
  last_one integer;
BEGIN
  IF jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) NOT BETWEEN 1 AND 100
    OR EXISTS (SELECT 1 FROM jsonb_array_elements(lines) e WHERE jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'label') IS DISTINCT FROM 'string'
      OR jsonb_typeof(e -> 'quantity') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'unit_cents') IS DISTINCT FROM 'number'
      OR length(btrim(e ->> 'label')) NOT BETWEEN 1 AND 200 OR (e ->> 'quantity')::numeric NOT BETWEEN 0 AND 1000000
      OR (e ->> 'unit_cents')::numeric NOT BETWEEN -100000000000 AND 100000000000 OR (e ->> 'unit_cents')::numeric <> trunc((e ->> 'unit_cents')::numeric)) THEN
    PERFORM app.refuse('22023');
  END IF;
  typed := (
    SELECT jsonb_agg(jsonb_build_object('line_no', x.ordinality, 'label', btrim(x.value ->> 'label') || CASE WHEN (x.value ->> 'quantity')::numeric = 1 THEN ''
        ELSE ' (' || replace(rtrim(rtrim(to_char((x.value ->> 'quantity')::numeric, 'FM9999990.000'), '0'), '.'), '.', ',') || ' × '
          || replace(to_char((x.value ->> 'unit_cents')::numeric / 100, 'FM999999999990.00'), '.', ',') || ' €)' END,
      'net', round((x.value ->> 'quantity')::numeric * (x.value ->> 'unit_cents')::numeric)::bigint))
    FROM jsonb_array_elements(lines) WITH ORDINALITY x);
  total := (SELECT sum(t.net) FROM jsonb_to_recordset(typed) AS t (net bigint));
  last_one := jsonb_array_length(typed);
  IF total <= 0 OR EXISTS (SELECT 1 FROM jsonb_to_recordset(typed) AS t (label text) WHERE length(t.label) > 200) THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN QUERY
  SELECT t.line_no, t.label, t.net,
    CASE WHEN t.line_no = last_one
      THEN round(total * 0.2)::bigint - coalesce((SELECT sum(round(u.net * 0.2)) FROM jsonb_to_recordset(typed) AS u (line_no integer, net bigint) WHERE u.line_no < t.line_no), 0)::bigint
      ELSE round(t.net * 0.2)::bigint END
  FROM jsonb_to_recordset(typed) AS t (line_no integer, label text, net bigint) ORDER BY t.line_no;
END
$$;

-- Saves a draft of invoice (a new one when `draft` is null): its author's alone. Nothing is numbered.
CREATE FUNCTION app.save_invoice_draft(draft uuid, template text, creditor uuid, lines jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  saved uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF template IS NULL OR template NOT IN ('frais', 'forfait') OR jsonb_typeof(lines) IS DISTINCT FROM 'array' OR jsonb_array_length(lines) > 100 THEN
    PERFORM app.refuse('22023');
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

CREATE FUNCTION app.delete_invoice_draft(draft uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  DELETE FROM public.invoice_drafts d WHERE d.id = draft;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  PERFORM app.log('INVOICE_DRAFT_DELETED', 'invoice_draft', draft, '{}'::jsonb);
END
$$;

-- The issuance: refused (LG409) when the total with tax is not the one confirmed, or the draft is gone since. The client
-- and the firm as they are today are kept with it, as for a credit note.
CREATE FUNCTION app.issue_invoice(draft uuid, template text, creditor uuid, lines jsonb, expected_gross bigint, firm jsonb)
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
  IF template IS NULL OR template NOT IN ('frais', 'forfait') OR jsonb_typeof(firm) IS DISTINCT FROM 'object' THEN
    PERFORM app.refuse('22023');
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
  INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, due_on, net_cents, vat_cents, gross_cents, snapshot, created_by, on_behalf_of_id)
  VALUES (made, 'INVOICE', invoice_number, creditor, today, today + 30, net, vat, net + vat,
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

-- An invoice typed by hand, settled: once, for what the credit notes left of it (`expected_left`, refused LG409 when it
-- changed), on a day between its issuance and today.
CREATE FUNCTION app.settle_invoice(target uuid, paid date, how payment_method, expected_left bigint) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target_row record;
  left_cents bigint;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  SELECT d.id, d.issued_on, d.due_on INTO target_row FROM public.billing_documents d WHERE d.id = target AND d.kind = 'INVOICE';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF paid IS NULL OR how IS NULL OR paid < target_row.issued_on OR paid > (now() AT TIME ZONE 'Europe/Paris')::date THEN
    PERFORM app.refuse('22023');
  END IF;
  left_cents := app.invoice_left(target);
  -- A commission invoice is settled by its remittance; one already settled, or cancelled by a credit note, is no more due.
  IF target_row.due_on IS NULL OR app.invoice_settled_on(target) IS NOT NULL OR left_cents <= 0 OR left_cents IS DISTINCT FROM expected_left THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.invoice_settlements (invoice_id, paid_on, method, amount_cents, recorded_by, on_behalf_of_id)
  VALUES (target, paid, how, left_cents, app.user_id(), app.on_behalf_of());
  PERFORM app.log('INVOICE_SETTLED', 'billing_document', target, '{}'::jsonb);
END
$$;

-- As in 20261127070000_billing_overview, with what an invoice typed by hand adds: its due day, the drafts of the caller.
CREATE OR REPLACE FUNCTION app.billing_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  this_year integer := extract(year FROM (now() AT TIME ZONE 'Europe/Paris'));
  year_start date := date_trunc('year', (now() AT TIME ZONE 'Europe/Paris'))::date;
  month_start date := date_trunc('month', (now() AT TIME ZONE 'Europe/Paris'))::date;
BEGIN
  -- As all of the billing: the Director, or whoever acts for them by the administrative delegation.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'invoices', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'number', d.number, 'issuedOn', d.issued_on, 'dueOn', d.due_on, 'creditorId', d.creditor_id, 'gross', d.gross_cents,
          'left', app.invoice_left(d.id), 'settledOn', app.invoice_settled_on(d.id),
          'credited', (SELECT count(*) FROM public.billing_documents c WHERE c.corrected_id = d.id),
          'labels', (SELECT coalesce(jsonb_agg(l.label ORDER BY l.net_cents DESC, l.label), '[]') FROM public.billing_lines l WHERE l.document_id = d.id))
        ORDER BY d.issued_on DESC, d.number DESC)
      FROM (SELECT * FROM public.billing_documents i WHERE i.kind = 'INVOICE' ORDER BY i.issued_on DESC, i.number DESC LIMIT 500) d), '[]'),
    'drafts', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'templateId', r.template_id, 'creditorId', r.creditor_id, 'lines', r.lines, 'updatedAt', r.updated_at)
        ORDER BY r.updated_at DESC)
      FROM (SELECT * FROM public.invoice_drafts x ORDER BY x.updated_at DESC LIMIT 100) r), '[]'),
    'nextInvoice', 'FA-' || this_year || '-' || lpad((coalesce((SELECT s.last_value FROM public.number_sequences s WHERE s.kind = 'INVOICE' AND s.year = this_year), 0) + 1)::text, 4, '0'),
    -- Invoiced, before VAT, credit notes of the same period taken off.
    'yearNet', (SELECT coalesce(sum(CASE WHEN d.kind = 'INVOICE' THEN d.net_cents ELSE -d.net_cents END), 0)::bigint FROM public.billing_documents d
      WHERE d.issued_on >= year_start AND d.issued_on <= today),
    'yearCount', (SELECT count(*) FROM public.billing_documents d WHERE d.kind = 'INVOICE' AND d.issued_on >= year_start AND d.issued_on <= today),
    'monthNet', (SELECT coalesce(sum(CASE WHEN d.kind = 'INVOICE' THEN d.net_cents ELSE -d.net_cents END), 0)::bigint FROM public.billing_documents d
      WHERE d.issued_on >= month_start AND d.issued_on <= today),
    'monthCount', (SELECT count(*) FROM public.billing_documents d WHERE d.kind = 'INVOICE' AND d.issued_on >= month_start AND d.issued_on <= today),
    -- Not settled, by a remittance or by hand: what the credit notes left of them, VAT included.
    'dueGross', (SELECT coalesce(sum(o.left_cents), 0)::bigint FROM (SELECT app.invoice_left(d.id) AS left_cents FROM public.billing_documents d
      WHERE d.kind = 'INVOICE' AND app.invoice_settled_on(d.id) IS NULL) o WHERE o.left_cents > 0),
    'dueCount', (SELECT count(*) FROM (SELECT app.invoice_left(d.id) AS left_cents FROM public.billing_documents d
      WHERE d.kind = 'INVOICE' AND app.invoice_settled_on(d.id) IS NULL) o WHERE o.left_cents > 0)
  );
END
$$;

-- As in 20261206100000_remittance_details, with the due day of an invoice typed by hand and how it was settled.
CREATE OR REPLACE FUNCTION app.billing_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF NOT ((app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE')) OR app.actor_kind() = 'CREDITOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Another creditor's document, or none: the same answer.
  IF app.actor_kind() = 'CREDITOR' AND NOT app.partner_document(target) THEN
    PERFORM app.refuse('LG404');
  END IF;
  SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'number', d.number, 'issuedOn', d.issued_on, 'dueOn', d.due_on, 'net', d.net_cents, 'vat', d.vat_cents,
      'gross', d.gross_cents, 'reason', d.reason, 'scope', d.scope, 'followUp', d.follow_up, 'snapshot', d.snapshot,
      'client', jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name), 'address', c.address,
        'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number),
      'corrected', (SELECT jsonb_build_object('number', i.number, 'issuedOn', i.issued_on) FROM public.billing_documents i WHERE i.id = d.corrected_id),
      'settledOn', CASE WHEN d.kind = 'INVOICE' THEN app.invoice_settled_on(d.id) END,
      'settledBy', (SELECT s.method FROM public.invoice_settlements s WHERE s.invoice_id = d.id),
      'coversUntil', (SELECT b.covers_until FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id WHERE r.invoice_id = d.id LIMIT 1),
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents, 'gross', l.gross_cents) ORDER BY l.id), '[]')
        FROM public.billing_lines l WHERE l.document_id = d.id))
  INTO found
  FROM public.billing_documents d JOIN public.creditors c ON c.id = d.creditor_id
  WHERE d.id = target;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;

REVOKE ALL ON FUNCTION app.invoice_lines(jsonb), app.save_invoice_draft(uuid, text, uuid, jsonb), app.delete_invoice_draft(uuid),
  app.issue_invoice(uuid, text, uuid, jsonb, bigint, jsonb), app.settle_invoice(uuid, date, payment_method, bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.save_invoice_draft(uuid, text, uuid, jsonb), app.delete_invoice_draft(uuid),
  app.issue_invoice(uuid, text, uuid, jsonb, bigint, jsonb), app.settle_invoice(uuid, date, payment_method, bigint) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The forgetter: a settlement goes with its invoice (20261205010000_billing_pdfs).
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_invoices(targets uuid[]) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  family uuid[];
BEGIN
  SELECT targets || coalesce(array_agg(c.id), '{}') INTO family FROM public.billing_documents c WHERE c.corrected_id = ANY (targets);
  DELETE FROM public.credit_note_drafts f WHERE f.invoice_id = ANY (targets);
  DELETE FROM public.credit_note_refunds f WHERE f.credit_note_id = ANY (family);
  DELETE FROM public.invoice_settlements s WHERE s.invoice_id = ANY (targets);
  DELETE FROM public.billing_pdfs p WHERE p.document_id = ANY (family);
  -- The lines of a credit note cite those of its invoice: gone in the same statement.
  DELETE FROM public.billing_lines l WHERE l.document_id = ANY (family);
  DELETE FROM public.billing_documents d WHERE d.id = ANY (family);
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
