-- « PDF » of an invoice or a credit note of the firm (screen Facturation): the API asks, the worker writes the PDF with
-- Chromium from what `app.billing_print` reads, as for the preview of a template (migration 20261204160000). One row per
-- request, read by whoever asked alone; asking again removes their former ones, so that one at most is kept for each
-- colleague. The Director, or the manager acting for them, as all of the billing.

CREATE TABLE billing_pdfs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  requested_by uuid NOT NULL REFERENCES users (id),
  -- An invoice or a credit note is kept 10 years, then forgotten: its PDFs with it (`app.forget_invoices`).
  document_id uuid NOT NULL REFERENCES billing_documents (id),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'FAILED')),
  failure text CHECK (failure IN ('FIRM_INCOMPLETE', 'NOT_AVAILABLE')),
  pdf bytea CHECK (octet_length(pdf) <= 10485760),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT billing_pdfs_state CHECK (
    CASE status
      WHEN 'PENDING' THEN pdf IS NULL AND failure IS NULL
      WHEN 'READY' THEN pdf IS NOT NULL AND failure IS NULL
      ELSE pdf IS NULL AND failure IS NOT NULL
    END)
);
CREATE INDEX billing_pdfs_requested_by ON billing_pdfs (requested_by);
CREATE INDEX billing_pdfs_document ON billing_pdfs (document_id);

CALL app.secure('billing_pdfs');
-- Whoever may read the billing asks, as pending; reads their own rows once written; removes them when asking again.
CREATE POLICY staff_own ON billing_pdfs TO legarec_staff
  USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.acts_as_director('ADMINISTRATIVE') AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, document_id, status, failure, pdf, created_at), INSERT (requested_by, document_id), DELETE ON billing_pdfs TO legarec_staff;
-- The worker writes the PDF, or why there is none.
CREATE POLICY worker_all ON billing_pdfs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, requested_by, document_id, status), UPDATE (status, failure, pdf) ON billing_pdfs TO legarec_worker;

-- The forgetter removes them with their invoice, 10 years after (migration 20261126200000_accounting_retention).
GRANT SELECT (document_id), DELETE ON billing_pdfs TO legarec_forgetter;
CREATE POLICY forgetter_all ON billing_pdfs TO legarec_forgetter USING (true) WITH CHECK (true);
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
  DELETE FROM public.billing_pdfs p WHERE p.document_id = ANY (family);
  -- The lines of a credit note cite those of its invoice: gone in the same statement.
  DELETE FROM public.billing_lines l WHERE l.document_id = ANY (family);
  DELETE FROM public.billing_documents d WHERE d.id = ANY (family);
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What the PDF of an invoice or a credit note prints, read by whoever may read the billing. A credit note prints the
-- identity of the firm and of the client kept at its issuance (`snapshot`); an invoice has none kept: its client is read as
-- it is today, and the firm from the settings (decision of 05/12/2026).
CREATE FUNCTION app.billing_print(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT jsonb_build_object('id', d.id, 'kind', d.kind, 'number', d.number, 'issuedOn', d.issued_on, 'net', d.net_cents, 'vat', d.vat_cents,
      'gross', d.gross_cents, 'reason', d.reason, 'scope', d.scope, 'followUp', d.follow_up, 'snapshot', d.snapshot,
      'client', jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name), 'address', c.address,
        'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number),
      'corrected', (SELECT jsonb_build_object('number', i.number, 'issuedOn', i.issued_on) FROM public.billing_documents i WHERE i.id = d.corrected_id),
      'settledOn', CASE WHEN d.kind = 'INVOICE' THEN app.invoice_settled_on(d.id) END,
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

GRANT EXECUTE ON FUNCTION app.billing_print(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
