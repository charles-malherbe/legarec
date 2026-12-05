-- PDF et « Envoyer » des devis et contrats (lot S, question 300, suite de la question 299). Le même chemin que les factures :
-- l'API demande, le worker écrit le PDF (gabarit `commercial.hbs`) pour qui l'a demandé ; « Envoyer » ouvre un message de
-- la boîte OVH du collaborateur, vers un contact du créancier, PDF joint au départ. Un devis à un prospect n'a pas de
-- contact : PDF seulement.

-- A request of PDF names an invoice or a credit note, or a quote or a contract: one of them. The retention removes the
-- requests of a quote or a contract with it, in the same statement (maintenance, `commercial-documents`).
ALTER TABLE billing_pdfs ALTER COLUMN document_id DROP NOT NULL;
ALTER TABLE billing_pdfs ADD COLUMN commercial_id uuid REFERENCES commercial_documents (id);
ALTER TABLE billing_pdfs ADD CONSTRAINT billing_pdfs_target CHECK (num_nonnulls(document_id, commercial_id) = 1);
CREATE INDEX billing_pdfs_commercial ON billing_pdfs (commercial_id);
GRANT SELECT (commercial_id), INSERT (commercial_id) ON billing_pdfs TO legarec_staff;
GRANT SELECT (commercial_id) ON billing_pdfs TO legarec_worker;
CREATE POLICY retention_purge ON billing_pdfs FOR DELETE TO legarec_retention USING (commercial_id IS NOT NULL);
CREATE POLICY retention_read ON billing_pdfs FOR SELECT TO legarec_retention USING (commercial_id IS NOT NULL);
GRANT SELECT (commercial_id), DELETE ON billing_pdfs TO legarec_retention;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What the PDF of a quote or a contract prints, read by whoever may read the billing; NULL for anyone else, and for an id
-- that is no issued quote nor contract (the caller then reads an invoice or a credit note).
CREATE FUNCTION app.commercial_print(target uuid) RETURNS jsonb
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
          'gross', l.net_cents + l.vat_cents) ORDER BY l.line_no), '[]') FROM app.invoice_lines(d.lines) l) ELSE '[]' END)
    FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL);
END
$$;

-- As in 20261205123000_billing_email, a quote or a contract too: its creditor, whose contacts it may be sent to. A quote to
-- a prospect has none: not found, as an unknown document.
CREATE OR REPLACE FUNCTION app.billing_creditor(target uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.creditor_id INTO found FROM public.billing_documents d WHERE d.id = target;
  IF found IS NULL THEN
    SELECT d.creditor_id INTO found FROM public.commercial_documents d WHERE d.id = target AND d.number IS NOT NULL;
  END IF;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;

REVOKE ALL ON FUNCTION app.commercial_print(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.commercial_print(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
