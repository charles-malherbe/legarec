-- Factures, avoirs, devis et contrats imprimés depuis les modèles du cabinet (lot H2, demande de l'utilisateur du 13/12/2026 :
-- « Mettre en place Handlebars.js pour Modèle de documents Recouvrement, Facturation et Email-transactionnels »). Les cinq
-- modèles de Paramètres › Modèles (fac-com, fac-frais, fac-forfait, dev-amiable, con-convention) s'importent, se valident
-- et se publient comme les courriers ; un document émis garde la version de son modèle en service le jour de son émission
-- (question 458, par défaut) : un PDF téléchargé de nouveau après une nouvelle publication reste identique.
--   * Facture de commission (validation des reversements) : version en service de fac-com.
--   * Facture saisie à la main : celle de fac-frais ou de fac-forfait, selon son modèle.
--   * Avoir : celle de la facture qu'il corrige (il s'imprime avec son modèle).
--   * Devis : dev-amiable ; contrat : con-convention.
-- Vide (NULL) quand aucune version n'était publiée, et pour les documents émis avant cette migration : ils s'impriment avec
-- la version du catalogue, réécrite depuis les pages fixes d'avant (`billing.hbs`, `commercial.hbs`), donc à l'identique.
-- Écrite une fois, à l'émission : aucun rôle ne la change (pas de droit UPDATE sur billing_documents ; commercial_documents
-- n'en donne pas sur cette colonne, et un document émis ne change plus, `app.keep_commercial_issued`).

ALTER TABLE billing_documents ADD COLUMN template_version_id uuid REFERENCES template_versions (id);
ALTER TABLE commercial_documents ADD COLUMN template_version_id uuid REFERENCES template_versions (id);
CREATE INDEX billing_documents_template_version ON billing_documents (template_version_id) WHERE template_version_id IS NOT NULL;
CREATE INDEX commercial_documents_template_version ON commercial_documents (template_version_id) WHERE template_version_id IS NOT NULL;

-- Kept at the issuance, by whoever issues (the functions of the billing, as legarec_definer, which reads the versions).
CREATE FUNCTION app.pin_billing_template() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.template_version_id IS NULL THEN
    IF NEW.kind = 'CREDIT_NOTE' THEN
      NEW.template_version_id := (SELECT d.template_version_id FROM public.billing_documents d WHERE d.id = NEW.corrected_id);
    ELSIF NEW.due_on IS NULL THEN
      -- An invoice of commission, written by the validation of the remittances.
      NEW.template_version_id := (SELECT v.id FROM public.template_versions v WHERE v.template_code = 'fac-com' AND v.state = 'PUBLISHED');
    END IF;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.pin_billing_template() FROM PUBLIC;
CREATE TRIGGER pin_template BEFORE INSERT ON billing_documents FOR EACH ROW EXECUTE FUNCTION app.pin_billing_template();

CREATE FUNCTION app.pin_commercial_template() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Issued (a number), never a draft.
  IF NEW.number IS NOT NULL AND NEW.template_version_id IS NULL THEN
    NEW.template_version_id := (SELECT v.id FROM public.template_versions v
      WHERE v.template_code = CASE NEW.kind WHEN 'QUOTE' THEN 'dev-amiable' ELSE 'con-convention' END AND v.state = 'PUBLISHED');
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.pin_commercial_template() FROM PUBLIC;
CREATE TRIGGER pin_template BEFORE INSERT ON commercial_documents FOR EACH ROW EXECUTE FUNCTION app.pin_commercial_template();

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The version of a template in service, if one was published here; NULL: the catalogue's.
CREATE FUNCTION app.template_in_service(code text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.id FROM public.template_versions v WHERE v.template_code = code AND v.state = 'PUBLISHED'
$$;

-- The version a document kept, as its PDF prints it: its code and its source, even archived since; NULL without one.
CREATE FUNCTION app.kept_template(version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT jsonb_build_object('code', v.template_code, 'source', v.source) FROM public.template_versions v WHERE v.id = version
$$;
REVOKE ALL ON FUNCTION app.template_in_service(text), app.kept_template(uuid) FROM PUBLIC;

-- As in 20261206130000_manual_invoices, with the version of its template in service kept.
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
  INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, due_on, net_cents, vat_cents, gross_cents, template_version_id, snapshot,
    created_by, on_behalf_of_id)
  VALUES (made, 'INVOICE', invoice_number, creditor, today, today + 30, net, vat, net + vat, app.template_in_service('fac-' || template),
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

-- As in 20261206130000_manual_invoices, with the version of its template it kept.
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

-- As in 20261206150000_commercial_pdfs, with the version of its template it kept.
CREATE OR REPLACE FUNCTION app.commercial_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'templateId', d.template_id, 'number', d.number, 'issuedOn', d.issued_on,
        'validUntil', d.valid_until, 'net', d.net_cents, 'vat', d.vat_cents, 'gross', d.gross_cents, 'snapshot', d.snapshot, 'terms', d.terms,
        'decision', d.decision, 'decidedOn', d.decided_on, 'creditorId', d.creditor_id,
        'lines', CASE WHEN d.kind = 'QUOTE' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'net', l.net_cents, 'vat', l.vat_cents,
          'gross', l.net_cents + l.vat_cents) ORDER BY l.line_no), '[]') FROM app.invoice_lines(d.lines) l) ELSE '[]' END,
        'template', app.kept_template(d.template_version_id))
    FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL);
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
