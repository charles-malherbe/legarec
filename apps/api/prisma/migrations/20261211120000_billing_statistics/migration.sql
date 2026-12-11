-- « Statistiques » of the screen « Facturation » (11/12/2026): over a period and the one before it, what the firm invoiced
-- (credit notes of the same period taken off) and what was settled; as of today, what is still due and what is late; twelve
-- months of both, and the same by creditor. Aggregates only, computed here so that they count every invoice, not only the
-- 500 the list shows. Read only: no table, no column, nothing the previous version of the code would miss.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.billing_statistics(first_day date, last_day date, previous_first date, previous_last date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  last_month date := date_trunc('month', least(last_day, today))::date;
BEGIN
  -- As all of the billing: the Director, or whoever acts for them by the administrative delegation.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (
    WITH documents AS MATERIALIZED (
      SELECT d.id, d.kind, d.creditor_id, d.issued_on, d.due_on,
        CASE WHEN d.kind = 'INVOICE' THEN d.net_cents ELSE -d.net_cents END AS net,
        CASE WHEN d.kind = 'INVOICE' THEN d.gross_cents ELSE -d.gross_cents END AS gross,
        CASE WHEN d.kind = 'INVOICE' THEN app.invoice_settled_on(d.id) END AS settled_on,
        CASE WHEN d.kind = 'INVOICE' THEN app.invoice_left(d.id) END AS left_cents,
        -- Settled by hand: the amount noted. Retained from a remittance: the invoice.
        coalesce((SELECT s.amount_cents FROM public.invoice_settlements s WHERE s.invoice_id = d.id), d.gross_cents) AS paid
      FROM public.billing_documents d
    ), due AS (
      SELECT d.creditor_id, d.left_cents, coalesce(d.due_on < today, false) AS late
      FROM documents d WHERE d.kind = 'INVOICE' AND d.settled_on IS NULL AND d.left_cents > 0
    )
    SELECT jsonb_build_object(
      'invoicedNet', coalesce(sum(d.net) FILTER (WHERE d.issued_on BETWEEN first_day AND last_day), 0)::bigint,
      'invoicedGross', coalesce(sum(d.gross) FILTER (WHERE d.issued_on BETWEEN first_day AND last_day), 0)::bigint,
      'invoices', count(*) FILTER (WHERE d.kind = 'INVOICE' AND d.issued_on BETWEEN first_day AND last_day),
      'invoicedBefore', coalesce(sum(d.net) FILTER (WHERE d.issued_on BETWEEN previous_first AND previous_last), 0)::bigint,
      'creditedNet', coalesce(-sum(d.net) FILTER (WHERE d.kind = 'CREDIT_NOTE' AND d.issued_on BETWEEN first_day AND last_day), 0)::bigint,
      'creditNotes', count(*) FILTER (WHERE d.kind = 'CREDIT_NOTE' AND d.issued_on BETWEEN first_day AND last_day),
      'collected', coalesce(sum(d.paid) FILTER (WHERE d.settled_on BETWEEN first_day AND last_day), 0)::bigint,
      'settled', count(*) FILTER (WHERE d.settled_on BETWEEN first_day AND last_day),
      'collectedBefore', coalesce(sum(d.paid) FILTER (WHERE d.settled_on BETWEEN previous_first AND previous_last), 0)::bigint,
      -- Invoices typed by hand only: a commission is retained from the remittance that issues it.
      'delayDays', round(avg(d.settled_on - d.issued_on) FILTER (WHERE d.due_on IS NOT NULL AND d.settled_on BETWEEN first_day AND last_day))::integer,
      'delayCount', count(*) FILTER (WHERE d.due_on IS NOT NULL AND d.settled_on BETWEEN first_day AND last_day),
      'due', (SELECT coalesce(sum(u.left_cents), 0)::bigint FROM due u),
      'dueCount', (SELECT count(*) FROM due),
      'late', (SELECT coalesce(sum(u.left_cents) FILTER (WHERE u.late), 0)::bigint FROM due u),
      'lateCount', (SELECT count(*) FROM due u WHERE u.late),
      'months', (
        SELECT jsonb_agg(jsonb_build_object('month', to_char(m.start, 'YYYY-MM-DD'),
            'invoiced', (SELECT coalesce(sum(x.gross), 0)::bigint FROM documents x WHERE date_trunc('month', x.issued_on) = m.start),
            'collected', (SELECT coalesce(sum(x.paid), 0)::bigint FROM documents x WHERE date_trunc('month', x.settled_on) = m.start))
          ORDER BY m.start)
        FROM (SELECT generate_series(last_month - interval '11 months', last_month, interval '1 month') AS start) m),
      'creditors', (
        SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.creditor_id, 'invoiced', c.invoiced, 'collected', c.collected, 'due', c.due)
          ORDER BY c.invoiced DESC, c.due DESC, c.creditor_id), '[]')
        FROM (
          SELECT x.creditor_id,
            coalesce(sum(x.gross) FILTER (WHERE x.issued_on BETWEEN first_day AND last_day), 0)::bigint AS invoiced,
            coalesce(sum(x.paid) FILTER (WHERE x.settled_on BETWEEN first_day AND last_day), 0)::bigint AS collected,
            coalesce((SELECT sum(u.left_cents) FROM due u WHERE u.creditor_id = x.creditor_id), 0)::bigint AS due,
            count(*) FILTER (WHERE x.issued_on BETWEEN first_day AND last_day OR x.settled_on BETWEEN first_day AND last_day) AS touched
          FROM documents x GROUP BY x.creditor_id
        ) c
        WHERE c.touched > 0 OR c.due > 0)
    )
    FROM documents d);
END
$$;

REVOKE ALL ON FUNCTION app.billing_statistics(date, date, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.billing_statistics(date, date, date, date) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
