-- « Relevé » of a creditor in PDF (lot S): its cases open during a period, the payments received on them and its remittances,
-- as the CSV of the portal (question 197). Asked by the creditor for itself (portal, Reversements) or by whoever may read the
-- billing (espace, Facturation › Reversements); the worker writes it with Chromium from what `app.creditor_statement` reads.
-- It names debtors: read once by whoever asked, then removed; asking again removes one's former request.

CREATE TABLE statement_pdfs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  requested_by uuid NOT NULL REFERENCES users (id),
  creditor_id uuid NOT NULL REFERENCES creditors (id),
  period_from date NOT NULL,
  period_to date NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'READY', 'FAILED')),
  failure text CHECK (failure IN ('FIRM_INCOMPLETE', 'NOT_AVAILABLE')),
  pdf bytea CHECK (octet_length(pdf) <= 10485760),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT statement_pdfs_period CHECK (period_from <= period_to AND period_to - period_from < 366),
  CONSTRAINT statement_pdfs_state CHECK (
    CASE status
      WHEN 'PENDING' THEN pdf IS NULL AND failure IS NULL
      WHEN 'READY' THEN pdf IS NOT NULL AND failure IS NULL
      ELSE pdf IS NULL AND failure IS NOT NULL
    END)
);
CREATE INDEX statement_pdfs_requested_by ON statement_pdfs (requested_by);
CREATE INDEX statement_pdfs_creditor ON statement_pdfs (creditor_id);

CALL app.secure('statement_pdfs');
-- The team: whoever may read the billing, for any creditor; their own rows only.
CREATE POLICY staff_own ON statement_pdfs TO legarec_staff
  USING (requested_by = (SELECT app.user_id()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND app.acts_as_director('ADMINISTRATIVE') AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, creditor_id, period_from, period_to, status, failure, pdf, created_at), INSERT (requested_by, creditor_id, period_from, period_to),
  DELETE ON statement_pdfs TO legarec_staff;
-- A creditor: its own statement only.
CREATE POLICY partner_own ON statement_pdfs TO legarec_partner
  USING (requested_by = (SELECT app.user_id()) AND creditor_id = (SELECT app.partner_creditor()))
  WITH CHECK (requested_by = (SELECT app.user_id()) AND creditor_id = (SELECT app.partner_creditor()) AND status = 'PENDING' AND pdf IS NULL AND failure IS NULL);
GRANT SELECT (id, requested_by, creditor_id, period_from, period_to, status, failure, pdf, created_at), INSERT (requested_by, creditor_id, period_from, period_to),
  DELETE ON statement_pdfs TO legarec_partner;
-- The worker writes the PDF, or why there is none.
CREATE POLICY worker_all ON statement_pdfs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, requested_by, creditor_id, period_from, period_to, status), UPDATE (status, failure, pdf) ON statement_pdfs TO legarec_worker;

GRANT SELECT (external_reference, deposited_name) ON cases TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- What the statement of a creditor prints for a period, both days included: the creditor itself, or whoever may read the
-- billing. The name of a debtor is the one the portal shows, never on a case anonymized.
CREATE FUNCTION app.creditor_statement(creditor uuid, from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found jsonb;
BEGIN
  IF NOT ((app.actor_kind() = 'CREDITOR' AND app.partner_creditor() = creditor)
      OR (app.actor_kind() = 'STAFF' AND app.acts_as_director('ADMINISTRATIVE'))) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF from_day IS NULL OR to_day IS NULL OR from_day > to_day OR to_day - from_day >= 366 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT jsonb_build_object('creditor', jsonb_build_object('name', k.name, 'legalName', coalesce(nullif(k.legal_name, ''), k.name)),
      'from', from_day, 'to', to_day,
      'cases', coalesce((
        SELECT jsonb_agg(jsonb_build_object('reference', c.reference, 'externalReference', c.external_reference,
            'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, d.name) END, 'status', c.status,
            'openedOn', c.opened_on, 'confided', (SELECT coalesce(sum(i.principal_cents), 0) FROM public.case_invoices i WHERE i.case_id = c.id),
            'recovered', (SELECT coalesce(sum(p.amount_cents), 0) FROM public.payments p WHERE p.case_id = c.id AND p.status <> 'BOUNCED'))
          ORDER BY c.opened_on, c.reference)
        FROM (SELECT x.id, x.debtor_id, x.reference, x.external_reference, x.deposited_name, x.anonymized_at, x.status, x.opened_on
          FROM public.cases x WHERE x.creditor_id = creditor AND x.opened_on <= to_day AND (x.closed_on IS NULL OR x.closed_on >= from_day)
          ORDER BY x.opened_on, x.reference LIMIT 2000) c JOIN public.debtors d ON d.id = c.debtor_id), '[]'),
      'payments', coalesce((
        SELECT jsonb_agg(jsonb_build_object('on', p.received_on, 'reference', c.reference, 'externalReference', c.external_reference,
            'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, d.name) END, 'method', p.method,
            'amount', p.amount_cents, 'bounced', p.status = 'BOUNCED')
          ORDER BY p.received_on, c.reference)
        FROM (SELECT y.case_id, y.received_on, y.method, y.amount_cents, y.status
          FROM public.payments y WHERE y.creditor_id = creditor AND y.received_on BETWEEN from_day AND to_day
          ORDER BY y.received_on LIMIT 5000) p JOIN public.cases c ON c.id = p.case_id JOIN public.debtors d ON d.id = c.debtor_id), '[]'),
      'remittances', coalesce((
        SELECT jsonb_agg(jsonb_build_object('on', r.on_day, 'count', r.payments, 'collected', r.collected_cents, 'fee', r.fee_gross_cents, 'net', r.to_pay_cents)
          ORDER BY r.on_day)
        FROM (SELECT x.*, coalesce(b.paid_on, (b.validated_at AT TIME ZONE 'Europe/Paris')::date) AS on_day
          FROM public.remittances x JOIN public.remittance_batches b ON b.id = x.batch_id
          WHERE x.creditor_id = creditor AND x.state IN ('READY', 'PAID')) r
        WHERE r.on_day BETWEEN from_day AND to_day), '[]'))
  INTO found
  FROM public.creditors k WHERE k.id = creditor;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;

GRANT EXECUTE ON FUNCTION app.creditor_statement(uuid, date, date) TO legarec_staff, legarec_partner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
