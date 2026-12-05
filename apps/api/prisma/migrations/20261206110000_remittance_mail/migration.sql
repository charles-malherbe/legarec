-- « Reversement et facture » (lot S, e-mail `remittance-invoice` of the kit): once the transfers of a batch are marked paid,
-- each creditor paid in it is told by e-mail, at each active account of its space (portal open), with links to its space
-- where the statement and the invoice wait in PDF. One task per remittance and per account, queued with the request in the
-- name of who marked the batch paid; the worker reads again, with their rights, what the message says. Never the name of
-- a debtor in the message: the detail stays behind the sign-in of the portal.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Whom to tell of a batch paid: each remittance paid and each active account of its creditor's space.
CREATE FUNCTION app.remittance_recipients(batch uuid) RETURNS TABLE (remittance_id uuid, user_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT r.id, u.id
  FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id JOIN public.creditors c ON c.id = r.creditor_id
    JOIN public.users u ON u.creditor_id = r.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE'
  WHERE r.batch_id = batch AND b.status = 'PAID' AND r.state = 'PAID' AND c.portal_enabled
  ORDER BY r.id, u.id;
END
$$;
REVOKE ALL ON FUNCTION app.remittance_recipients(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remittance_recipients(uuid) TO legarec_staff;

-- What the e-mail of one remittance paid says to one account of its creditor, read by whoever may read the billing; null
-- when the account or the remittance is no longer what it was (account disabled, portal closed).
CREATE FUNCTION app.remittance_mail(remittance uuid, recipient uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT jsonb_build_object('email', u.email, 'firstName', u.first_name, 'creditor', c.name, 'paidOn', b.paid_on, 'until', b.covers_until,
      'since', (SELECT max(p.covers_until) + 1 FROM public.remittance_batches p WHERE p.validated_at < b.validated_at),
      'collected', r.collected_cents, 'fees', r.fee_gross_cents, 'net', r.to_pay_cents, 'account', a.iban_masked,
      'invoice', d.number, 'invoiceNet', d.net_cents, 'invoiceVat', d.vat_cents, 'invoiceGross', d.gross_cents)
  INTO found
  FROM public.remittances r JOIN public.remittance_batches b ON b.id = r.batch_id JOIN public.creditors c ON c.id = r.creditor_id
    JOIN public.users u ON u.id = recipient AND u.creditor_id = r.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE'
    JOIN public.billing_documents d ON d.id = r.invoice_id
    LEFT JOIN public.creditor_bank_accounts a ON a.id = r.bank_account_id
  WHERE r.id = remittance AND r.state = 'PAID' AND b.status = 'PAID' AND c.portal_enabled;
  RETURN found;
END
$$;
REVOKE ALL ON FUNCTION app.remittance_mail(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.remittance_mail(uuid, uuid) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
