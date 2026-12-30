-- Who collected a payment (asked by the user, 30/12/2026, DECISIONS.md): the firm, or the creditor directly. A payment the
-- creditor collected lowers the debt and bears the commission of the mandate; it is never transferred to the creditor again.
CREATE TYPE payment_collector AS ENUM ('FIRM', 'CREDITOR');
ALTER TABLE payments ADD COLUMN collected_by payment_collector NOT NULL DEFAULT 'FIRM';

ALTER TABLE payments DROP CONSTRAINT payments_cheque;
ALTER TABLE payments ADD CONSTRAINT payments_cheque CHECK (
  CASE
    WHEN method = 'CHEQUE' THEN (collected_by = 'CREDITOR' OR (cheque_number IS NOT NULL AND bank IS NOT NULL)) AND status IN ('RECEIVED', 'DEPOSITED', 'CASHED', 'BOUNCED')
    ELSE cheque_number IS NULL AND bank IS NULL AND deposited_on IS NULL AND status IN ('TO_RECONCILE', 'RECONCILED')
      AND (method <> 'TRANSFER' OR collected_by = 'CREDITOR' OR label IS NOT NULL)
  END);
-- Only a transfer to the firm waits for the bank; what the creditor collected is final, or came back unpaid.
ALTER TABLE payments ADD CONSTRAINT payments_waiting CHECK (
  (status <> 'TO_RECONCILE' OR (method = 'TRANSFER' AND collected_by = 'FIRM')) AND (collected_by = 'FIRM' OR status IN ('CASHED', 'RECONCILED', 'BOUNCED')));

-- The firm still asks for a cheque or a transfer: a plan and an invoice of the firm know no other means.
ALTER TABLE payment_plans ADD CONSTRAINT payment_plans_method CHECK (method IN ('CHEQUE', 'TRANSFER'));
ALTER TABLE invoice_settlements ADD CONSTRAINT invoice_settlements_method CHECK (method IN ('CHEQUE', 'TRANSFER'));

GRANT SELECT (collected_by) ON payments TO legarec_staff, legarec_worker;
GRANT SELECT (collected_by), INSERT (collected_by) ON payments TO legarec_definer;

CREATE FUNCTION app.payment_label(means payment_method) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE means::text WHEN 'CHEQUE' THEN 'Chèque' WHEN 'TRANSFER' THEN 'Virement' WHEN 'CARD' THEN 'Carte bancaire' WHEN 'DIRECT_DEBIT' THEN 'Prélèvement'
    WHEN 'CASH' THEN 'Espèces' ELSE 'Moyen non spécifié' END
$$;
REVOKE ALL ON FUNCTION app.payment_label(payment_method) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.payment_label(payment_method) TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET ROLE legarec_definer;

-- As in 20261221100100_invoice_status_rules, with who collected it and the new means.
CREATE OR REPLACE FUNCTION app.record_payment(target uuid, wanted payment_method, amount integer, received date, deposited date, cheque text, bank_name text, label_text text,
  reconciled boolean, parts jsonb, collector payment_collector) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  paid uuid := app.uuid_v7();
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  claims_fees boolean;
  -- Final at once: whatever the creditor holds already, and the means nobody has to match with the bank.
  final boolean := collector = 'CREDITOR' OR wanted NOT IN ('CHEQUE', 'TRANSFER') OR (wanted = 'TRANSFER' AND reconciled);
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  IF collector IS NULL OR received > today OR (deposited IS NOT NULL AND (wanted <> 'CHEQUE' OR collector = 'CREDITOR' OR deposited < received OR deposited > today)) OR jsonb_typeof(parts) <> 'array' THEN
    PERFORM app.refuse('22023');
  END IF;
  INSERT INTO public.payments (id, case_id, creditor_id, method, amount_cents, status, received_on, deposited_on, settled_at, cheque_number, bank, label, collected_by, recorded_by, on_behalf_of_id)
  VALUES (paid, target, held.creditor_id, wanted, amount,
    CASE WHEN wanted = 'CHEQUE' THEN CASE WHEN final THEN 'CASHED' WHEN deposited IS NULL THEN 'RECEIVED' ELSE 'DEPOSITED' END WHEN final THEN 'RECONCILED' ELSE 'TO_RECONCILE' END::payment_status,
    received, deposited, CASE WHEN final THEN now() END,
    CASE WHEN wanted = 'CHEQUE' THEN nullif(btrim(cheque), '') END, CASE WHEN wanted = 'CHEQUE' THEN nullif(btrim(bank_name), '') END, nullif(btrim(label_text), ''), collector,
    app.user_id(), app.on_behalf_of());
  INSERT INTO public.payment_allocations (case_id, creditor_id, payment_id, invoice_id, component, amount_cents)
  SELECT target, held.creditor_id, paid, (part ->> 'invoice')::uuid, (part ->> 'component')::allocation_component, (part ->> 'amount')::integer
  FROM jsonb_array_elements(parts) AS part;
  -- Principal: never on an invoice while an older one is still owed.
  IF EXISTS (
    SELECT 1 FROM public.payment_allocations a JOIN public.case_invoices i ON i.id = a.invoice_id
    JOIN public.case_invoices older ON older.case_id = target AND (older.due_on, older.number COLLATE "C") < (i.due_on, i.number COLLATE "C")
    WHERE a.payment_id = paid AND a.component = 'PRINCIPAL' AND older.principal_paid_cents < older.principal_cents
  ) THEN
    PERFORM app.refuse('22023');
  END IF;
  -- Indemnities: 40 € per invoice past due on the day, between professionals, if the mandate claims it; after the principal.
  SELECT d.kind <> 'INDIVIDUAL' AND coalesce(m.fixed_indemnity, false) INTO claims_fees
  FROM public.debtors d LEFT JOIN public.mandates m ON m.id = held.mandate_id AND m.creditor_id = held.creditor_id WHERE d.id = held.debtor_id;
  IF EXISTS (SELECT 1 FROM public.payment_allocations a WHERE a.payment_id = paid AND a.component IN ('FEES', 'OVERPAYMENT'))
    AND EXISTS (SELECT 1 FROM public.case_invoices i WHERE i.case_id = target AND i.principal_paid_cents < i.principal_cents) THEN
    PERFORM app.refuse('22023');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.case_invoices i
    WHERE i.case_id = target AND coalesce((
      SELECT sum(a.amount_cents) FROM public.payment_allocations a JOIN public.payments p ON p.id = a.payment_id
      WHERE a.invoice_id = i.id AND a.component = 'FEES' AND p.status <> 'BOUNCED'), 0) > (CASE WHEN claims_fees AND i.due_on < received THEN 4000 ELSE 0 END)
  ) THEN
    PERFORM app.refuse('22023');
  END IF;
  -- Over: only once every indemnity due is paid.
  IF EXISTS (SELECT 1 FROM public.payment_allocations a WHERE a.payment_id = paid AND a.component = 'OVERPAYMENT') AND claims_fees AND EXISTS (
    SELECT 1 FROM public.case_invoices i
    WHERE i.case_id = target AND i.due_on < received AND i.state NOT IN ('CREDITED', 'WRITTEN_OFF') AND coalesce((
      SELECT sum(a.amount_cents) FROM public.payment_allocations a JOIN public.payments p ON p.id = a.payment_id
      WHERE a.invoice_id = i.id AND a.component = 'FEES' AND p.status <> 'BOUNCED'), 0) < 4000
  ) THEN
    PERFORM app.refuse('22023');
  END IF;
  -- The firm gives a receipt for what it received itself, never for what the creditor did.
  IF final AND collector = 'FIRM' THEN
    PERFORM app.issue_receipt(paid);
  END IF;
  PERFORM app.add_case_event(target, 'PAYMENT_RECORDED', 'Paiement enregistré', app.payment_label(wanted) || CASE WHEN collector = 'CREDITOR' THEN ' encaissé directement par le créancier' ELSE '' END, 'success', true);
  PERFORM app.log('PAYMENT_RECORDED', 'case', target, '{}');
  RETURN paid;
END
$$;
-- The version of the application still running during the deployment calls it without the collector.
CREATE OR REPLACE FUNCTION app.record_payment(target uuid, wanted payment_method, amount integer, received date, deposited date, cheque text, bank_name text, label_text text,
  reconciled boolean, parts jsonb) RETURNS uuid
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app.record_payment(target, wanted, amount, received, deposited, cheque, bank_name, label_text, reconciled, parts, 'FIRM')
$$;
REVOKE ALL ON FUNCTION app.record_payment(uuid, payment_method, integer, date, date, text, text, text, boolean, jsonb, payment_collector) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.record_payment(uuid, payment_method, integer, date, date, text, text, text, boolean, jsonb, payment_collector) TO legarec_staff;

-- As in 20261217170000_accounting, but for a cheque the creditor cashed itself.
CREATE OR REPLACE FUNCTION app.change_payment(target uuid, paid uuid, wanted payment_status, why text, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  payment record;
  allowed boolean;
  given record;
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  SELECT p.id, p.method, p.status, p.version, p.amount_cents, p.creditor_id, p.collected_by INTO payment FROM public.payments p WHERE p.id = paid AND p.case_id = target FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  allowed := CASE payment.method
    WHEN 'CHEQUE' THEN (payment.status IN ('RECEIVED', 'DEPOSITED') AND wanted IN ('CASHED', 'BOUNCED')) OR (payment.status = 'CASHED' AND wanted = 'BOUNCED')
    ELSE payment.status = 'TO_RECONCILE' AND wanted = 'RECONCILED'
  END;
  IF payment.version <> expected_version OR NOT allowed THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF wanted = 'BOUNCED' THEN
    -- Under the lock of the remittances: a batch validated at the same time took the cheque, or never will.
    IF payment.status = 'CASHED' THEN
      PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
    END IF;
    -- No longer settled (`payments_settled`): the day it was cashed is in the history of the case.
    UPDATE public.payments p SET status = 'BOUNCED', bounced_at = now(), bounce_reason = nullif(btrim(why), ''), settled_at = NULL, version = p.version + 1
    WHERE p.id = paid;
    INSERT INTO public.payment_allocations (case_id, creditor_id, payment_id, invoice_id, component, amount_cents, reverses_id)
    SELECT a.case_id, a.creditor_id, a.payment_id, a.invoice_id, a.component, -a.amount_cents, a.id
    FROM public.payment_allocations a WHERE a.payment_id = paid AND a.reverses_id IS NULL;
    UPDATE public.cases c SET status = 'OVERDUE', closed_on = NULL WHERE c.id = target AND c.status = 'SETTLED';
    SELECT l.remittance_id, l.amount_cents INTO given FROM public.remittance_lines l WHERE l.payment_id = paid AND l.kind = 'PAYMENT';
    -- Nothing was given back of a cheque the creditor cashed itself: nothing to take back (30/12/2026).
    IF given.remittance_id IS NOT NULL AND given.amount_cents > 0 THEN
      INSERT INTO public.remittance_clawbacks (payment_id, case_id, creditor_id, amount_cents, remitted_id, created_by, on_behalf_of_id)
      VALUES (paid, target, payment.creditor_id, given.amount_cents, given.remittance_id, app.user_id(), app.on_behalf_of());
      PERFORM app.add_case_event(target, 'PAYMENT_BOUNCED', 'Chèque impayé', 'Déjà reversé : repris sur le prochain reversement', 'danger', true);
    ELSE
      PERFORM app.add_case_event(target, 'PAYMENT_BOUNCED', 'Chèque impayé', NULL, 'danger', true);
    END IF;
    PERFORM app.log('PAYMENT_BOUNCED', 'case', target, '{}');
  ELSIF wanted = 'RECONCILED' THEN
    PERFORM app.reconcile_transfer(target, paid);
  ELSE
    UPDATE public.payments p SET status = wanted, settled_at = now(), version = p.version + 1 WHERE p.id = paid;
    PERFORM app.issue_receipt(paid);
    PERFORM app.add_case_event(target, 'PAYMENT_SETTLED', 'Paiement définitif, quittance générée', NULL, 'success', true);
    PERFORM app.log('PAYMENT_SETTLED', 'case', target, '{}');
  END IF;
END
$$;

-- As in 20261217170000_accounting: a payment the creditor collected gives nothing back, its commission is withheld on the others.
CREATE OR REPLACE FUNCTION app.remittance_core(until date, only_creditor uuid)
RETURNS TABLE (creditor_id uuid, case_id uuid, payment_id uuid, kind remittance_line_kind, amount_cents bigint, fee_net_cents bigint, has_mandate boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH switch AS (SELECT app.commission_switch() AS day), paid AS (
    SELECT p.id, p.case_id, p.creditor_id,
      -- What the creditor collected itself is never transferred to it again; its commission is owed all the same.
      CASE WHEN p.collected_by = 'CREDITOR' THEN 0::bigint ELSE p.amount_cents::bigint END AS amount, m.id IS NOT NULL AS has_mandate,
      CASE WHEN (SELECT day FROM switch) IS NOT NULL AND app.settled_day(p.settled_at) >= (SELECT day FROM switch) THEN 0::bigint
        ELSE round(p.amount_cents::numeric * (CASE WHEN coalesce(p.settled_in_litigation, c.status = 'LITIGATION') THEN m.litigation_rate_bp ELSE m.amicable_rate_bp END) / 10000)::bigint
      END AS fee
    FROM public.payments p JOIN public.cases c ON c.id = p.case_id LEFT JOIN public.mandates m ON m.id = c.mandate_id
    WHERE (only_creditor IS NULL OR p.creditor_id = only_creditor) AND p.status IN ('CASHED', 'RECONCILED') AND p.settled_at IS NOT NULL
      AND (p.settled_at AT TIME ZONE 'Europe/Paris')::date <= until
      AND NOT EXISTS (SELECT 1 FROM public.remittance_lines l WHERE l.payment_id = p.id)
  )
  SELECT paid.creditor_id, paid.case_id, paid.id, 'PAYMENT'::remittance_line_kind, paid.amount, coalesce(paid.fee, 0), paid.has_mandate FROM paid
  UNION ALL
  -- The opening fee of a case, once, with its first remittance (question 156).
  SELECT DISTINCT ON (c.id) c.creditor_id, c.id, NULL::uuid, 'OPENING_FEE'::remittance_line_kind, 0::bigint, m.opening_fee_cents::bigint, true
  FROM paid JOIN public.cases c ON c.id = paid.case_id JOIN public.mandates m ON m.id = c.mandate_id
  WHERE m.opening_fee_cents > 0 AND NOT EXISTS (SELECT 1 FROM public.remittance_lines l WHERE l.case_id = c.id AND l.kind = 'OPENING_FEE')
$$;

-- As before, with « direct »: collected by the creditor.
CREATE OR REPLACE FUNCTION app.remittance_draft_lines(until date, creditor uuid) RETURNS jsonb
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
        'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, 'method', p.method, 'direct', coalesce(p.collected_by = 'CREDITOR', false),
        'amount', l.amount_cents, 'feeNet', l.fee_net_cents, 'feeVat', NULL)
      ORDER BY p.received_on NULLS FIRST, c.reference)
    FROM (SELECT y.* FROM app.remittance_core(until, creditor) y ORDER BY y.case_id, y.payment_id LIMIT 5000) l
      JOIN public.cases c ON c.id = l.case_id JOIN public.debtors x ON x.id = c.debtor_id
      LEFT JOIN public.payments p ON p.id = l.payment_id), '[]');
END
$$;

CREATE OR REPLACE FUNCTION app.remittance_statement(creditor uuid, remittance uuid) RETURNS jsonb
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
      'clawbacks', r.clawback_cents,
      'lines', coalesce((
        SELECT jsonb_agg(jsonb_build_object('kind', l.kind, 'on', p.received_on, 'reference', c.reference, 'externalReference', c.external_reference,
            'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, 'method', p.method, 'direct', coalesce(p.collected_by = 'CREDITOR', false),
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

-- Money the creditor holds already does not keep the data of a debtor from being erased.
CREATE OR REPLACE FUNCTION app.erasure_blockers(person uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN EXISTS (SELECT 1 FROM public.cases c WHERE c.debtor_id = person AND c.closed_on IS NULL) THEN 'OPEN_CASE' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.payments p JOIN public.cases c ON c.id = p.case_id
      WHERE c.debtor_id = person AND p.status IN ('RECEIVED', 'DEPOSITED', 'TO_RECONCILE')) THEN 'PAYMENT_PENDING' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.payments p JOIN public.cases c ON c.id = p.case_id
      WHERE c.debtor_id = person AND p.status IN ('CASHED', 'RECONCILED') AND p.collected_by = 'FIRM'
        AND NOT EXISTS (SELECT 1 FROM public.remittance_lines l JOIN public.remittances r ON r.id = l.remittance_id WHERE l.payment_id = p.id AND r.state = 'PAID'))
      THEN 'NOT_REMITTED' END
  ], NULL)
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
