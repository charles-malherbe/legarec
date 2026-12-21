-- What the four new statuses of an invoice do (21/12/2026).
--
-- PARTIAL: written by the allocations, when a payment covers a part of the principal. DISPUTED: the invoice is still owed
-- but no reminder claims it (`claimableOf`, apps/api/src/modules/payments/ledger.ts). CREDITED (the creditor cancels it)
-- and WRITTEN_OFF (closed without payment): it is no longer owed. What was left of its principal is set aside in
-- `waived_cents` and the principal comes down to what was paid, so that every sum « principal − paid » of the application
-- leaves it out; taken back to another status, its principal comes back whole.
ALTER TABLE case_invoices ADD COLUMN waived_cents integer NOT NULL DEFAULT 0;
ALTER TABLE case_invoices
  DROP CONSTRAINT case_invoices_principal,
  ADD CONSTRAINT case_invoices_principal CHECK (
    principal_cents BETWEEN CASE WHEN state IN ('CREDITED', 'WRITTEN_OFF') THEN 0 ELSE 1 END AND claimed_cents
  ),
  ADD CONSTRAINT case_invoices_waived CHECK (
    waived_cents = 0 OR (state IN ('CREDITED', 'WRITTEN_OFF') AND waived_cents > 0 AND principal_cents + waived_cents <= claimed_cents)
  );
GRANT SELECT (waived_cents) ON case_invoices TO legarec_staff, legarec_worker, legarec_partner, legarec_debtor;
GRANT SELECT (waived_cents), UPDATE (principal_cents, waived_cents) ON case_invoices TO legarec_definer;

-- Whoever changes the status writes the status alone: the amounts follow here.
CREATE FUNCTION app.waive_invoice() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  closed constant invoice_state[] := ARRAY['CREDITED', 'WRITTEN_OFF']::invoice_state[];
BEGIN
  IF NEW.state = ANY (closed) AND NOT OLD.state = ANY (closed) THEN
    NEW.waived_cents := NEW.principal_cents - NEW.principal_paid_cents;
    NEW.principal_cents := NEW.principal_paid_cents;
  ELSIF OLD.state = ANY (closed) AND NOT NEW.state = ANY (closed) THEN
    NEW.principal_cents := NEW.principal_cents + NEW.waived_cents;
    NEW.waived_cents := 0;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER waive_invoice BEFORE UPDATE OF state ON case_invoices FOR EACH ROW EXECUTE FUNCTION app.waive_invoice();

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Paid in full, an invoice is settled; in part, « Partiellement réglée ». A payment that bounces takes it back. A promise, a
-- plan, a request of a copy or a dispute stays as it is until everything is paid. On an invoice no longer owed, what
-- bounces goes back to what was set aside: it is never owed again by itself.
CREATE OR REPLACE FUNCTION app.follow_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.component = 'PRINCIPAL' THEN
    UPDATE public.case_invoices i SET
      principal_paid_cents = i.principal_paid_cents + NEW.amount_cents,
      principal_cents = i.principal_cents + NEW.amount_cents,
      waived_cents = i.waived_cents - NEW.amount_cents
    WHERE i.id = NEW.invoice_id AND i.case_id = NEW.case_id AND i.state IN ('CREDITED', 'WRITTEN_OFF');
    IF NOT FOUND THEN
      UPDATE public.case_invoices i SET
        principal_paid_cents = i.principal_paid_cents + NEW.amount_cents,
        state = CASE
          WHEN i.principal_paid_cents + NEW.amount_cents = i.principal_cents THEN 'SETTLED'::invoice_state
          WHEN i.state NOT IN ('TO_PROCESS', 'IN_PROGRESS', 'PARTIAL', 'SETTLED') THEN i.state
          WHEN i.principal_paid_cents + NEW.amount_cents > 0 THEN 'PARTIAL'::invoice_state
          WHEN i.state = 'TO_PROCESS' THEN i.state
          ELSE 'IN_PROGRESS'::invoice_state
        END
      WHERE i.id = NEW.invoice_id AND i.case_id = NEW.case_id;
    END IF;
  END IF;
  RETURN NULL;
END
$$;

-- As before; an invoice partly paid is covered too, and comes back partly paid.
CREATE OR REPLACE FUNCTION app.follow_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'ACTIVE' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'ACTIVE') THEN
    UPDATE public.case_invoices i SET state = 'PLAN'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state IN ('TO_PROCESS', 'IN_PROGRESS', 'PARTIAL', 'PROMISE');
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' THEN
    UPDATE public.case_invoices i SET state = CASE WHEN i.principal_paid_cents > 0 THEN 'PARTIAL' ELSE 'IN_PROGRESS' END::invoice_state
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state = 'PLAN';
  END IF;
  RETURN NULL;
END
$$;
CREATE OR REPLACE FUNCTION app.follow_promise() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.outcome = 'PROMISE_TO_PAY' AND (TG_OP = 'INSERT' OR OLD.outcome IS DISTINCT FROM 'PROMISE_TO_PAY') THEN
    UPDATE public.case_invoices i SET state = 'PROMISE'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state IN ('TO_PROCESS', 'IN_PROGRESS', 'PARTIAL');
  ELSIF TG_OP = 'UPDATE' AND OLD.outcome = 'PROMISE_TO_PAY' AND NEW.outcome IS DISTINCT FROM 'PROMISE_TO_PAY'
    AND NOT EXISTS (SELECT 1 FROM public.calls k WHERE k.case_id = NEW.case_id AND k.id <> NEW.id AND k.outcome = 'PROMISE_TO_PAY') THEN
    UPDATE public.case_invoices i SET state = CASE WHEN i.principal_paid_cents > 0 THEN 'PARTIAL' ELSE 'IN_PROGRESS' END::invoice_state
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state = 'PROMISE';
  END IF;
  RETURN NULL;
END
$$;

-- As before, but no indemnity is waited for on an invoice no longer owed.
CREATE OR REPLACE FUNCTION app.record_payment(target uuid, wanted payment_method, amount integer, received date, deposited date, cheque text, bank_name text, label_text text,
  reconciled boolean, parts jsonb) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  paid uuid := app.uuid_v7();
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  claims_fees boolean;
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  IF received > today OR (deposited IS NOT NULL AND (wanted <> 'CHEQUE' OR deposited < received OR deposited > today)) OR jsonb_typeof(parts) <> 'array' THEN
    PERFORM app.refuse('22023');
  END IF;
  INSERT INTO public.payments (id, case_id, creditor_id, method, amount_cents, status, received_on, deposited_on, settled_at, cheque_number, bank, label, recorded_by, on_behalf_of_id)
  VALUES (paid, target, held.creditor_id, wanted, amount,
    CASE WHEN wanted = 'CHEQUE' THEN CASE WHEN deposited IS NULL THEN 'RECEIVED' ELSE 'DEPOSITED' END WHEN reconciled THEN 'RECONCILED' ELSE 'TO_RECONCILE' END::payment_status,
    received, deposited, CASE WHEN wanted = 'TRANSFER' AND reconciled THEN now() END,
    CASE WHEN wanted = 'CHEQUE' THEN cheque END, CASE WHEN wanted = 'CHEQUE' THEN btrim(bank_name) END, CASE WHEN wanted = 'TRANSFER' THEN btrim(label_text) END,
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
  IF wanted = 'TRANSFER' AND reconciled THEN
    PERFORM app.issue_receipt(paid);
  END IF;
  PERFORM app.add_case_event(target, 'PAYMENT_RECORDED', 'Paiement enregistré', CASE WHEN wanted = 'CHEQUE' THEN 'Chèque' ELSE 'Virement' END, 'success', true);
  PERFORM app.log('PAYMENT_RECORDED', 'case', target, '{}');
  RETURN paid;
END
$$;

-- As before; « Confié » keeps what was written off, and leaves out what the creditor cancelled.
CREATE OR REPLACE FUNCTION app.creditor_statement(creditor uuid, from_day date, to_day date) RETURNS jsonb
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
            'openedOn', c.opened_on, 'confided', (SELECT coalesce(sum(i.principal_cents + CASE WHEN i.state = 'WRITTEN_OFF' THEN i.waived_cents ELSE 0 END), 0) FROM public.case_invoices i WHERE i.case_id = c.id),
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

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The invoices already paid in part: read past the policies forced on the owner, which would hide them all.
ALTER TABLE case_invoices NO FORCE ROW LEVEL SECURITY;
UPDATE case_invoices SET state = 'PARTIAL'
WHERE principal_paid_cents > 0 AND principal_paid_cents < principal_cents AND state IN ('TO_PROCESS', 'IN_PROGRESS');
ALTER TABLE case_invoices FORCE ROW LEVEL SECURITY;
