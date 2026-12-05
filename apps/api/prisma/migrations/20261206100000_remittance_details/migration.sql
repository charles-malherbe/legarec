-- Lot S, what does not wait for a firm decision:
-- 1. « Détail des encaissements » of a creditor in the batch to validate (Facturation › Reversements): the payments and
--    opening fees behind its row, read from the same computation as the batch (`app.remittance_core`). A batch validated
--    reads its own lines with `app.remittance_statement` (20261205140000_remittance_statement).
-- 2. The PDF of the invoices and credit notes of a creditor in its space (portal, Reversements): the same table and the
--    same worker as Facturation (20261205010000_billing_pdfs), its own documents only. Asking again removes its former
--    request, as for the team.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The lines of a creditor in the next batch, as `app.remittance_draft(until)` counts them: whoever may read the billing.
-- The name of a debtor is the one the portal shows, never on a case anonymized.
CREATE FUNCTION app.remittance_draft_lines(until date, creditor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF until IS NULL OR creditor IS NULL THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('kind', l.kind, 'on', p.received_on, 'reference', c.reference, 'externalReference', c.external_reference,
        'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, 'method', p.method,
        'amount', l.amount_cents, 'feeNet', l.fee_net_cents, 'feeVat', NULL)
      ORDER BY p.received_on NULLS FIRST, c.reference)
    FROM (SELECT y.* FROM app.remittance_core(until, creditor) y ORDER BY y.case_id, y.payment_id LIMIT 5000) l
      JOIN public.cases c ON c.id = l.case_id JOIN public.debtors x ON x.id = c.debtor_id
      LEFT JOIN public.payments p ON p.id = l.payment_id), '[]');
END
$$;
REVOKE ALL ON FUNCTION app.remittance_draft_lines(date, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remittance_draft_lines(date, uuid) TO legarec_staff;

-- A document of the firm addressed to the creditor of the account connected.
CREATE FUNCTION app.partner_document(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.actor_kind() = 'CREDITOR' AND EXISTS (
    SELECT 1 FROM public.billing_documents d WHERE d.id = target AND d.creditor_id = app.partner_creditor()), false)
$$;
REVOKE ALL ON FUNCTION app.partner_document(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.partner_document(uuid) TO legarec_partner;

-- As in 20261205010000_billing_pdfs, and the creditor reads its own documents.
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
GRANT EXECUTE ON FUNCTION app.billing_print(uuid) TO legarec_partner;

-- Its invoices and credit notes, the latest first: what the portal lists under « Factures et avoirs ».
CREATE FUNCTION app.partner_billing() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  own uuid := app.partner_creditor();
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'CREDITOR' OR own IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', d.id, 'kind', d.kind, 'number', d.number, 'issuedOn', d.issued_on, 'net', d.net_cents,
        'vat', d.vat_cents, 'gross', d.gross_cents, 'corrects', i.number) ORDER BY d.issued_on DESC, d.number DESC)
    FROM (SELECT y.* FROM public.billing_documents y WHERE y.creditor_id = own ORDER BY y.issued_on DESC, y.number DESC LIMIT 500) d
      LEFT JOIN public.billing_documents i ON i.id = d.corrected_id), '[]');
END
$$;
REVOKE ALL ON FUNCTION app.partner_billing() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.partner_billing() TO legarec_partner;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- A creditor asks, as pending, for one of its own documents; reads its own rows once written; removes them when asking again.
CREATE POLICY partner_own ON billing_pdfs TO legarec_partner
  USING (requested_by = (SELECT app.user_id()) AND app.partner_document(document_id))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.partner_document(document_id) AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, document_id, status, failure, pdf, created_at), INSERT (requested_by, document_id), DELETE ON billing_pdfs TO legarec_partner;
