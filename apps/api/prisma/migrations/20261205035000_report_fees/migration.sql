-- « Honoraires » of the screen « Rapports » (question 201, answer of 27/11/2026): what the firm invoiced, before VAT, over a
-- period, the credit notes issued in the same period taken off; the same figure as « Facturation » (`app.billing_overview`).
-- For the Director, and for the manager while they hold the administrative delegation; anyone else gets NULL, never an
-- error: the rest of the report stays theirs. Read only: no table, no column.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.report_fees(creditor uuid, first_day date, last_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Whether the delegate acts on behalf of the Director or not: the delegation is a right to read the billing, here.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT (app.staff_role() = 'DIRECTOR' OR app.has_delegation('ADMINISTRATIVE')) THEN
    RETURN NULL;
  END IF;
  RETURN (
    SELECT jsonb_build_object(
      'net', coalesce(sum(CASE WHEN d.kind = 'INVOICE' THEN d.net_cents ELSE -d.net_cents END), 0)::bigint,
      'invoices', count(*) FILTER (WHERE d.kind = 'INVOICE'),
      'creditNotes', count(*) FILTER (WHERE d.kind = 'CREDIT_NOTE'))
    FROM public.billing_documents d
    WHERE d.issued_on >= first_day AND d.issued_on <= last_day AND (creditor IS NULL OR d.creditor_id = creditor));
END
$$;

GRANT EXECUTE ON FUNCTION app.report_fees(uuid, date, date) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
