-- Colonnes « Qté » et « PU HT » des factures, avoirs et devis (modèles du cabinet, archive legarec-documents-react.zip), comme
-- l'aperçu de Facturation les montre déjà.
--   * Un document déjà émis se réimprime sans changement : quantity_columns vaut faux pour lui, vrai pour ceux émis ensuite.
--   * Une facture saisie à la main garde la désignation, la quantité et le prix unitaire de chaque ligne ; son libellé
--     (« Frais de greffe (2 × 15.01 €) ») reste celui des écrans et des avoirs.
--   * Son rang aussi (line_no) : deux lignes écrites dans la même milliseconde se triaient au hasard par leur identifiant.
--   * Une ligne sans quantité saisie (commission, avoir) s'imprime « 1 » au prix de son montant HT, comme à l'écran.

ALTER TABLE billing_documents ADD COLUMN quantity_columns boolean NOT NULL DEFAULT false;
ALTER TABLE billing_documents ALTER COLUMN quantity_columns SET DEFAULT true;
ALTER TABLE commercial_documents ADD COLUMN quantity_columns boolean NOT NULL DEFAULT false;
ALTER TABLE commercial_documents ALTER COLUMN quantity_columns SET DEFAULT true;
ALTER TABLE billing_lines ADD COLUMN line_no integer, ADD COLUMN designation text, ADD COLUMN quantity numeric(10,3), ADD COLUMN unit_cents bigint;
-- As typed, the four together, or none.
ALTER TABLE billing_lines ADD CONSTRAINT billing_lines_typed CHECK (num_nonnulls(line_no, designation, quantity, unit_cents) IN (0, 4));

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261214140000_cents_separator, with what was typed beside the label: dropped first, its columns change.
DROP FUNCTION app.invoice_lines(jsonb);
CREATE FUNCTION app.invoice_lines(lines jsonb) RETURNS TABLE (line_no integer, label text, net_cents bigint, vat_cents bigint,
  designation text, quantity numeric, unit_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  typed jsonb;
  total bigint;
  last_one integer;
  -- The character before the cents of the unit price, as every amount is written.
  mark text := CASE app.cents_separator() WHEN 'comma' THEN ',' ELSE '.' END;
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
          || replace(to_char((x.value ->> 'unit_cents')::numeric / 100, 'FM999999999990.00'), '.', mark) || ' €)' END,
      'designation', btrim(x.value ->> 'label'), 'quantity', (x.value ->> 'quantity')::numeric, 'unit', (x.value ->> 'unit_cents')::numeric::bigint,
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
      ELSE round(t.net * 0.2)::bigint END,
    t.designation, t.quantity, t.unit
  FROM jsonb_to_recordset(typed) AS t (line_no integer, label text, net bigint, designation text, quantity numeric, unit bigint) ORDER BY t.line_no;
END
$$;
REVOKE ALL ON FUNCTION app.invoice_lines(jsonb) FROM PUBLIC;

-- As in 20261224110000_own_billing_templates, each line with what was typed.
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
  INSERT INTO public.billing_lines (document_id, label, net_cents, vat_cents, gross_cents, line_no, designation, quantity, unit_cents)
  SELECT made, l.label, l.net_cents, l.vat_cents, l.net_cents + l.vat_cents, l.line_no, l.designation, l.quantity, l.unit_cents
  FROM jsonb_to_recordset(issued) AS l (line_no integer, label text, net_cents bigint, vat_cents bigint, designation text, quantity numeric, unit_cents bigint) ORDER BY l.line_no;
  IF draft IS NOT NULL THEN
    DELETE FROM public.invoice_drafts d WHERE d.id = draft;
  END IF;
  PERFORM app.log('INVOICE_ISSUED', 'billing_document', made, '{}'::jsonb);
  RETURN NEXT;
END
$$;

-- As in 20261217100000_text_templates, the quantity and the unit price of a document issued since.
CREATE OR REPLACE FUNCTION app.billing_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF NOT ((app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE')) OR app.actor_kind() = 'CREDITOR'
      OR (app.actor_kind() = 'SYSTEM' AND app.setting('job') = 'billing-freeze')) THEN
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
      'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents, 'gross', l.gross_cents)
          || CASE WHEN d.quantity_columns THEN jsonb_build_object('label', coalesce(l.designation, l.label), 'quantity', coalesce(l.quantity, 1),
            'unit', coalesce(l.unit_cents, l.net_cents)) ELSE '{}' END ORDER BY l.line_no, l.id), '[]')
        FROM public.billing_lines l WHERE l.document_id = d.id),
      'template', app.kept_template(d.template_version_id))
  INTO found
  FROM public.billing_documents d JOIN public.creditors c ON c.id = d.creditor_id
  WHERE d.id = target;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;
-- As in 20261224110000_own_billing_templates, the same.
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
          'gross', l.net_cents + l.vat_cents)
          || CASE WHEN d.quantity_columns THEN jsonb_build_object('label', l.designation, 'quantity', l.quantity, 'unit', l.unit_cents) ELSE '{}' END
          ORDER BY l.line_no), '[]') FROM app.invoice_lines(d.lines) l) ELSE '[]' END,
        'template', app.kept_template(d.template_version_id))
    FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL);
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
