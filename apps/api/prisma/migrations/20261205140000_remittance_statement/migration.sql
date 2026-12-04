-- « Relevé de reversement » (lot P): the PDF of one remittance, its own lines first (each payment remitted and the opening fees,
-- with the commission before tax and its tax), its invoice and the credit notes given back with it, then the statement of
-- its period as written since 20261205103000_statement_pdfs. Asked by the creditor for its own remittance (portal,
-- Reversements) or by whoever may read the billing (espace, Facturation › Reversements). Same table, same reading once.
-- No foreign key: a remittance removed by the accounting retention leaves a request that the worker fails (`NOT_AVAILABLE`).

ALTER TABLE statement_pdfs ADD COLUMN remittance_id uuid;
GRANT SELECT (remittance_id), INSERT (remittance_id) ON statement_pdfs TO legarec_staff, legarec_partner;
GRANT SELECT (remittance_id) ON statement_pdfs TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What the statement of one remittance prints: the creditor itself, or whoever may read the billing. Only a remittance
-- made (ready or paid) has lines. The name of a debtor is the one the portal shows, never on a case anonymized.
CREATE FUNCTION app.remittance_statement(creditor uuid, remittance uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF NOT ((app.actor_kind() = 'CREDITOR' AND app.partner_creditor() = creditor)
      OR (app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE'))) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT jsonb_build_object('on', coalesce(b.paid_on, (b.validated_at AT TIME ZONE 'Europe/Paris')::date), 'paid', r.state = 'PAID',
      'invoice', d.number, 'payments', r.payments, 'collected', r.collected_cents, 'feeNet', r.fee_net_cents, 'feeVat', r.fee_vat_cents,
      'feeGross', r.fee_gross_cents, 'net', r.to_pay_cents,
      'credits', coalesce((SELECT sum(f.amount_cents) FROM public.credit_note_refunds f WHERE f.remittance_id = r.id), 0),
      'lines', coalesce((
        SELECT jsonb_agg(jsonb_build_object('kind', l.kind, 'on', p.received_on, 'reference', c.reference, 'externalReference', c.external_reference,
            'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, 'method', p.method,
            'amount', l.amount_cents, 'feeNet', l.fee_net_cents, 'feeVat', l.fee_vat_cents)
          ORDER BY p.received_on NULLS FIRST, c.reference)
        FROM (SELECT y.* FROM public.remittance_lines y WHERE y.remittance_id = r.id ORDER BY y.id LIMIT 5000) l
          JOIN public.cases c ON c.id = l.case_id JOIN public.debtors x ON x.id = c.debtor_id
          LEFT JOIN public.payments p ON p.id = l.payment_id), '[]'))
  INTO found
  FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id LEFT JOIN public.billing_documents d ON d.id = r.invoice_id
  WHERE r.id = remittance AND r.creditor_id = creditor AND r.state IN ('READY', 'PAID');
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;
REVOKE ALL ON FUNCTION app.remittance_statement(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remittance_statement(uuid, uuid) TO legarec_staff, legarec_partner;

-- The remittance of a creditor in a batch, for the team (a row of Facturation › Reversements names its batch and creditor).
CREATE FUNCTION app.batch_remittance(batch uuid, creditor uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT r.id INTO found FROM public.remittances r WHERE r.batch_id = batch AND r.creditor_id = creditor AND r.state IN ('READY', 'PAID');
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;
REVOKE ALL ON FUNCTION app.batch_remittance(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.batch_remittance(uuid, uuid) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
