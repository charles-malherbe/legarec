-- Reprises (lot S, question 297): a cheque cashed may still come back unpaid from the bank. Declared unpaid after it was
-- cashed, it is cancelled as before (opposite entries, the case reopened); if a remittance already gave it to its creditor,
-- its amount is taken back from the next remittance of this creditor (question 96), and the commission already invoiced on
-- it is corrected by a credit note prepared from Facturation › Reversements (R6). A creditor whose next remittance would be
-- negative is « sous le seuil » and waits, the reprise with it, for the batch after (question 157).

CREATE TABLE remittance_clawbacks (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  payment_id uuid NOT NULL UNIQUE REFERENCES payments (id),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  -- The amount remitted for the cheque, taken back whole; its commission comes back by the credit note.
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  -- The remittance that gave it, and the one that takes it back, once.
  remitted_id uuid NOT NULL REFERENCES remittances (id),
  remittance_id uuid REFERENCES remittances (id),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX remittance_clawbacks_waiting ON remittance_clawbacks (creditor_id) WHERE remittance_id IS NULL;
CREATE INDEX remittance_clawbacks_remitted ON remittance_clawbacks (remitted_id);
CREATE INDEX remittance_clawbacks_taken ON remittance_clawbacks (remittance_id);

-- What a remittance took back, with what it gave.
ALTER TABLE remittances ADD COLUMN clawback_cents bigint NOT NULL DEFAULT 0 CHECK (clawback_cents >= 0);

CALL app.secure_case_table('remittance_clawbacks');
CREATE POLICY definer_all ON remittance_clawbacks TO legarec_definer USING (true) WITH CHECK (true);
-- As every table attached to a case (20261126180000_case_retention): nothing added to an anonymized case nor changed in it.
CREATE POLICY case_not_forgotten_add ON remittance_clawbacks AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON remittance_clawbacks AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY forgetter_all ON remittance_clawbacks TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE (remittance_id) ON remittance_clawbacks TO legarec_definer;
GRANT SELECT (payment_id, remittance_id, remitted_id), DELETE ON remittance_clawbacks TO legarec_forgetter;
GRANT SELECT (cheque_number, bounced_at) ON payments TO legarec_definer;
GRANT SELECT (reference) ON cases TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261126000000_money, and a cheque cashed may come back unpaid: taken back from the next remittance when one gave it.
CREATE OR REPLACE FUNCTION app.change_payment(target uuid, paid uuid, wanted payment_status, why text, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  payment record;
  allowed boolean;
  given record;
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  SELECT p.id, p.method, p.status, p.version, p.amount_cents, p.creditor_id INTO payment FROM public.payments p WHERE p.id = paid AND p.case_id = target FOR UPDATE;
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
    IF given.remittance_id IS NOT NULL THEN
      INSERT INTO public.remittance_clawbacks (payment_id, case_id, creditor_id, amount_cents, remitted_id, created_by, on_behalf_of_id)
      VALUES (paid, target, payment.creditor_id, given.amount_cents, given.remittance_id, app.user_id(), app.on_behalf_of());
      PERFORM app.add_case_event(target, 'PAYMENT_BOUNCED', 'Chèque impayé', 'Déjà reversé : repris sur le prochain reversement', 'danger', true);
    ELSE
      PERFORM app.add_case_event(target, 'PAYMENT_BOUNCED', 'Chèque impayé', NULL, 'danger', true);
    END IF;
    PERFORM app.log('PAYMENT_BOUNCED', 'case', target, '{}');
  ELSE
    UPDATE public.payments p SET status = wanted, settled_at = now(), version = p.version + 1 WHERE p.id = paid;
    PERFORM app.issue_receipt(paid);
    PERFORM app.add_case_event(target, 'PAYMENT_SETTLED', 'Paiement définitif, quittance générée', NULL, 'success', true);
    PERFORM app.log('PAYMENT_SETTLED', 'case', target, '{}');
  END IF;
END
$$;

-- The summary of 20261126190000_credit_notes, with the reprises waiting for each creditor: one more column, what they take
-- from what is paid. A creditor with a reprise and nothing else has its row, « sous le seuil » until something covers it.
DROP FUNCTION app.remittance_draft(date);
DROP FUNCTION app.remittance_batch(uuid);
DROP FUNCTION app.remittance_summary(jsonb);

CREATE FUNCTION app.remittance_summary(sources jsonb)
RETURNS TABLE (creditor_id uuid, creditor text, state remittance_state, payments integer, collected_cents bigint, fee_net_cents bigint, fee_vat_cents bigint,
  to_pay_cents bigint, bank_account_id uuid, account text, credit_cents bigint, clawback_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  -- « 1 000 € » as well as « 100 € »: spaces, even unbreakable, are not part of the number.
  minimum_cents bigint := coalesce((SELECT round(replace(substring(translate(s.value #>> '{}', ' ' || chr(160) || chr(8239), '') FROM '[0-9]+(?:[,.][0-9]+)?'), ',', '.')::numeric * 100)::bigint
    FROM public.settings s WHERE s.key = 'firm.reversements.minimum'), 10000);
BEGIN
  RETURN QUERY
  WITH lines AS (
    SELECT * FROM jsonb_to_recordset(sources) AS x (creditor_id uuid, case_id uuid, payment_id uuid, kind remittance_line_kind, amount_cents bigint, fee_net_cents bigint, has_mandate boolean)
  ), kinds AS (
    -- The tax of each line of the invoice: one per kind.
    SELECT l.creditor_id, sum(l.fee_net_cents)::bigint AS net, round(sum(l.fee_net_cents) * 0.2)::bigint AS vat FROM lines l GROUP BY l.creditor_id, l.kind
  ), credits AS (
    -- Credit notes given back with the next remittance, not yet taken by one.
    SELECT f.creditor_id, sum(f.amount_cents)::bigint AS amount FROM public.credit_note_refunds f WHERE f.remittance_id IS NULL GROUP BY f.creditor_id
  ), clawbacks AS (
    -- Cheques unpaid after a remittance, not yet taken back by one.
    SELECT k.creditor_id, sum(k.amount_cents)::bigint AS amount FROM public.remittance_clawbacks k WHERE k.remittance_id IS NULL GROUP BY k.creditor_id
  ), sums AS (
    SELECT l.creditor_id, count(l.payment_id)::integer AS payments, sum(l.amount_cents)::bigint AS collected, bool_and(l.has_mandate) AS all_mandated,
      (SELECT sum(k.net)::bigint FROM kinds k WHERE k.creditor_id = l.creditor_id) AS net, (SELECT sum(k.vat)::bigint FROM kinds k WHERE k.creditor_id = l.creditor_id) AS vat
    FROM lines l GROUP BY l.creditor_id
    UNION ALL
    SELECT o.creditor_id, 0, 0::bigint, true, 0::bigint, 0::bigint
    FROM (SELECT c.creditor_id FROM credits c UNION SELECT k.creditor_id FROM clawbacks k) o WHERE NOT EXISTS (SELECT 1 FROM lines l WHERE l.creditor_id = o.creditor_id)
  ), accounts AS (
    SELECT DISTINCT ON (a.creditor_id) a.creditor_id, a.id, a.iban_masked FROM public.creditor_bank_accounts a
    WHERE a.valid_until IS NULL AND a.confirmed_at IS NOT NULL ORDER BY a.creditor_id, a.confirmed_at DESC
  ), deferring AS (
    SELECT DISTINCT ON (m.creditor_id) m.creditor_id, m.defer_small_remittances FROM public.mandates m
    WHERE m.starts_on <= (now() AT TIME ZONE 'Europe/Paris')::date AND (m.ends_on IS NULL OR m.ends_on >= (now() AT TIME ZONE 'Europe/Paris')::date)
    ORDER BY m.creditor_id, m.starts_on DESC
  ), owed AS (
    SELECT s.*, coalesce(c.amount, 0)::bigint AS credit, coalesce(k.amount, 0)::bigint AS clawback,
      s.collected - s.net - s.vat + coalesce(c.amount, 0) - coalesce(k.amount, 0) AS due
    FROM sums s LEFT JOIN credits c ON c.creditor_id = s.creditor_id LEFT JOIN clawbacks k ON k.creditor_id = s.creditor_id
  )
  SELECT s.creditor_id, k.name,
    (CASE
      WHEN NOT s.all_mandated THEN 'NO_MANDATE'
      WHEN a.id IS NULL THEN 'NO_ACCOUNT'
      -- Nothing to transfer, a negative balance (question 157), or under the threshold that the mandate defers (R3).
      WHEN s.due <= 0 OR (coalesce(d.defer_small_remittances, false) AND s.due < minimum_cents) THEN 'BELOW_MINIMUM'
      ELSE 'READY'
    END)::remittance_state,
    s.payments, s.collected, s.net, s.vat, greatest(s.due, 0), a.id, a.iban_masked, s.credit, s.clawback
  FROM owed s JOIN public.creditors k ON k.id = s.creditor_id LEFT JOIN accounts a ON a.creditor_id = s.creditor_id LEFT JOIN deferring d ON d.creditor_id = s.creditor_id
  ORDER BY k.name, s.creditor_id;
END
$$;

CREATE FUNCTION app.remittance_draft(until date)
RETURNS TABLE (creditor_id uuid, creditor text, state remittance_state, payments integer, collected_cents bigint, fee_net_cents bigint, fee_vat_cents bigint,
  to_pay_cents bigint, bank_account_id uuid, account text, credit_cents bigint, clawback_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT * FROM app.remittance_summary((SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM app.remittance_sources(until) x));
END
$$;

CREATE FUNCTION app.remittance_batch(batch uuid)
RETURNS TABLE (creditor_id uuid, creditor text, state remittance_state, payments integer, collected_cents bigint, fee_net_cents bigint, fee_vat_cents bigint,
  to_pay_cents bigint, bank_account_id uuid, account text, invoice text, reason text, credit_cents bigint, clawback_cents bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT r.creditor_id, k.name, r.state, r.payments, r.collected_cents, r.fee_net_cents, r.fee_vat_cents, r.to_pay_cents, r.bank_account_id, a.iban_masked, d.number, r.reason,
    coalesce((SELECT sum(f.amount_cents) FROM public.credit_note_refunds f WHERE f.remittance_id = r.id), 0)::bigint, r.clawback_cents
  FROM public.remittances r JOIN public.creditors k ON k.id = r.creditor_id LEFT JOIN public.creditor_bank_accounts a ON a.id = r.bank_account_id
    LEFT JOIN public.billing_documents d ON d.id = r.invoice_id
  WHERE r.batch_id = batch ORDER BY k.name, r.creditor_id;
END
$$;

-- As in 20261126190000_credit_notes, and the reprises waiting for each creditor remitted are taken back by its remittance:
-- the same ones as the summary counted, read after the same lock.
CREATE OR REPLACE FUNCTION app.validate_remittances(until date, expected jsonb, retained_ids uuid[], reasons text[]) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  batch uuid := app.uuid_v7();
  item record;
  made uuid;
  invoice uuid;
  numbered record;
  sources jsonb;
  summary jsonb;
  total bigint;
  transfers integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF cardinality(retained_ids) IS DISTINCT FROM cardinality(reasons) OR jsonb_typeof(expected) IS DISTINCT FROM 'array'
    OR EXISTS (SELECT 1 FROM unnest(reasons) r WHERE r IS NULL OR length(btrim(r)) NOT BETWEEN 1 AND 500)
    OR (SELECT count(DISTINCT x) FROM unnest(retained_ids) x) <> cardinality(retained_ids) THEN
    PERFORM app.refuse('22023');
  END IF;
  -- Until the day before (R2): a batch shown yesterday and validated after midnight has changed.
  IF until <> (now() AT TIME ZONE 'Europe/Paris')::date - 1 THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  sources := (SELECT coalesce(jsonb_agg(to_jsonb(x)), '[]') FROM app.remittance_sources(until) x);
  summary := (SELECT coalesce(jsonb_agg(to_jsonb(d)), '[]') FROM app.remittance_summary(sources) d);
  IF EXISTS (SELECT 1 FROM unnest(retained_ids) r WHERE NOT EXISTS (
    SELECT 1 FROM jsonb_to_recordset(summary) AS d (creditor_id uuid, state remittance_state) WHERE d.creditor_id = r AND d.state = 'READY')) THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- Creditor by creditor: the same amount towards the same account as shown.
  IF EXISTS (
    (SELECT d.creditor_id, d.to_pay_cents, d.bank_account_id FROM jsonb_to_recordset(summary) AS d (creditor_id uuid, state remittance_state, to_pay_cents bigint, bank_account_id uuid)
     WHERE d.state = 'READY' AND d.creditor_id <> ALL (retained_ids)
     EXCEPT SELECT e.creditor_id, e.to_pay_cents, e.bank_account_id FROM jsonb_to_recordset(expected) AS e (creditor_id uuid, to_pay_cents bigint, bank_account_id uuid))
    UNION ALL
    (SELECT e.creditor_id, e.to_pay_cents, e.bank_account_id FROM jsonb_to_recordset(expected) AS e (creditor_id uuid, to_pay_cents bigint, bank_account_id uuid)
     EXCEPT SELECT d.creditor_id, d.to_pay_cents, d.bank_account_id FROM jsonb_to_recordset(summary) AS d (creditor_id uuid, state remittance_state, to_pay_cents bigint, bank_account_id uuid)
     WHERE d.state = 'READY' AND d.creditor_id <> ALL (retained_ids))
  ) THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT coalesce(sum(d.to_pay_cents), 0), count(*) INTO total, transfers
  FROM jsonb_to_recordset(summary) AS d (creditor_id uuid, state remittance_state, to_pay_cents bigint) WHERE d.state = 'READY' AND d.creditor_id <> ALL (retained_ids);
  IF transfers = 0 THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.remittance_batches (id, covers_until, total_cents, transfers, validated_by, on_behalf_of_id)
  VALUES (batch, until, total, transfers, app.user_id(), app.on_behalf_of());
  FOR item IN
    SELECT d.*, r.reason FROM jsonb_to_recordset(summary) AS d (creditor_id uuid, state remittance_state, payments integer, collected_cents bigint, fee_net_cents bigint,
      fee_vat_cents bigint, to_pay_cents bigint, bank_account_id uuid, credit_cents bigint, clawback_cents bigint)
    LEFT JOIN unnest(retained_ids, reasons) AS r (creditor_id, reason) ON r.creditor_id = d.creditor_id WHERE d.state = 'READY'
  LOOP
    made := app.uuid_v7();
    invoice := NULL;
    IF item.reason IS NULL AND item.fee_net_cents > 0 THEN
      SELECT * INTO numbered FROM app.next_number('INVOICE');
      invoice := app.uuid_v7();
      INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, created_by, on_behalf_of_id)
      VALUES (invoice, 'INVOICE', 'FA-' || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0'), item.creditor_id, (now() AT TIME ZONE 'Europe/Paris')::date,
        item.fee_net_cents, item.fee_vat_cents, item.fee_net_cents + item.fee_vat_cents, app.user_id(), app.on_behalf_of());
      -- The same lines as the summary: their tax adds up to that of the invoice.
      INSERT INTO public.billing_lines (document_id, label, net_cents, vat_cents, gross_cents)
      SELECT invoice, CASE s.kind WHEN 'PAYMENT' THEN 'Honoraires de recouvrement' ELSE 'Frais d’ouverture de dossier' END,
        sum(s.fee_net_cents), round(sum(s.fee_net_cents) * 0.2), sum(s.fee_net_cents) + round(sum(s.fee_net_cents) * 0.2)
      FROM jsonb_to_recordset(sources) AS s (creditor_id uuid, kind remittance_line_kind, fee_net_cents bigint) WHERE s.creditor_id = item.creditor_id GROUP BY s.kind;
    END IF;
    INSERT INTO public.remittances (id, batch_id, creditor_id, state, payments, collected_cents, fee_net_cents, fee_vat_cents, fee_gross_cents, to_pay_cents,
      bank_account_id, invoice_id, reason, clawback_cents)
    VALUES (made, batch, item.creditor_id, (CASE WHEN item.reason IS NULL THEN 'READY' ELSE 'RETAINED' END)::remittance_state, item.payments, item.collected_cents,
      item.fee_net_cents, item.fee_vat_cents, item.fee_net_cents + item.fee_vat_cents, item.to_pay_cents, item.bank_account_id, invoice, nullif(btrim(item.reason), ''),
      CASE WHEN item.reason IS NULL THEN item.clawback_cents ELSE 0 END);
    IF item.reason IS NULL THEN
      INSERT INTO public.remittance_lines (remittance_id, case_id, creditor_id, kind, payment_id, amount_cents, fee_net_cents, fee_vat_cents)
      SELECT made, s.case_id, s.creditor_id, s.kind, s.payment_id, s.amount_cents, s.fee_net_cents, round(s.fee_net_cents * 0.2)
      FROM jsonb_to_recordset(sources) AS s (creditor_id uuid, case_id uuid, payment_id uuid, kind remittance_line_kind, amount_cents bigint, fee_net_cents bigint)
      WHERE s.creditor_id = item.creditor_id;
      UPDATE public.credit_note_refunds f SET remittance_id = made WHERE f.creditor_id = item.creditor_id AND f.remittance_id IS NULL;
      UPDATE public.remittance_clawbacks k SET remittance_id = made WHERE k.creditor_id = item.creditor_id AND k.remittance_id IS NULL;
    ELSE
      PERFORM app.log('REMITTANCE_RETAINED', 'remittance', made, '{}'::jsonb);
    END IF;
  END LOOP;
  PERFORM app.log('REMITTANCES_VALIDATED', 'remittance_batch', batch, jsonb_build_object('count', least(transfers, 999)));
  RETURN batch;
END
$$;

-- « Reprises » of Facturation › Reversements: those waiting, and those taken back by a batch of the last 90 days, each
-- with the invoice of the remittance that gave the cheque and the commission it billed on it (for the credit note, R6).
CREATE FUNCTION app.remittance_clawback_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', k.id, 'creditorId', k.creditor_id, 'creditor', c.name, 'reference', x.reference, 'cheque', p.cheque_number,
        'bouncedOn', (p.bounced_at AT TIME ZONE 'Europe/Paris')::date, 'amount', k.amount_cents, 'feeNet', l.fee_net_cents, 'feeVat', l.fee_vat_cents,
        'remittedOn', coalesce(g.paid_on, (g.validated_at AT TIME ZONE 'Europe/Paris')::date), 'invoiceId', r.invoice_id, 'invoice', d.number,
        'takenOn', (t.validated_at AT TIME ZONE 'Europe/Paris')::date)
      ORDER BY k.remittance_id IS NOT NULL, k.created_at DESC)
    FROM (SELECT y.* FROM public.remittance_clawbacks y LEFT JOIN public.remittances w ON w.id = y.remittance_id LEFT JOIN public.remittance_batches v ON v.id = w.batch_id
          WHERE y.remittance_id IS NULL OR v.validated_at >= now() - interval '90 days' ORDER BY y.created_at DESC LIMIT 500) k
      JOIN public.creditors c ON c.id = k.creditor_id JOIN public.cases x ON x.id = k.case_id JOIN public.payments p ON p.id = k.payment_id
      JOIN public.remittances r ON r.id = k.remitted_id JOIN public.remittance_batches g ON g.id = r.batch_id
      LEFT JOIN public.billing_documents d ON d.id = r.invoice_id
      LEFT JOIN public.remittance_lines l ON l.payment_id = k.payment_id AND l.kind = 'PAYMENT'
      LEFT JOIN public.remittances u ON u.id = k.remittance_id LEFT JOIN public.remittance_batches t ON t.id = u.batch_id), '[]');
END
$$;
REVOKE ALL ON FUNCTION app.remittance_clawback_list() FROM PUBLIC;

-- The statement of one remittance (20261205140000_remittance_statement), with what it took back.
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

GRANT EXECUTE ON FUNCTION app.remittance_draft(date), app.remittance_batch(uuid), app.remittance_clawback_list() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The accounting retention (20261126200000_accounting_retention): a reprise goes with its payment, or with the remittance
-- that took it back; a batch whose cheque is still to be taken back stays, as money the creditor owes.
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_payments(targets uuid[]) RETURNS void
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  files uuid[];
BEGIN
  SELECT coalesce(array_agg(r.document_id), '{}') INTO files FROM public.receipts r WHERE r.payment_id = ANY (targets) AND r.document_id IS NOT NULL;
  DELETE FROM public.remittance_clawbacks k WHERE k.payment_id = ANY (targets);
  DELETE FROM public.payment_allocations a WHERE a.payment_id = ANY (targets);
  DELETE FROM public.receipts r WHERE r.payment_id = ANY (targets);
  DELETE FROM public.payments p WHERE p.id = ANY (targets);
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now(), visible_to_debtor = false,
    shared_with_creditor_at = NULL, shared_by = NULL
  WHERE d.id = ANY (files) AND d.purged_at IS NULL;
END
$$;

CREATE OR REPLACE FUNCTION app.forget_remittances() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  cutoff date := app.accounting_cutoff();
  pool uuid[];
  kept uuid[];
  gone uuid[];
  invoices uuid[];
  paid uuid[];
  touched_invoice uuid[];
  touched_batch uuid[];
BEGIN
  -- After a validation, a credit note or a draft under way, before the next one. Only a batch marked as paid is taken, and
  -- nothing writes such a batch any more.
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  -- Which invoice touches which batch, read once.
  SELECT coalesce(array_agg(t.invoice_id), '{}'), coalesce(array_agg(t.batch_id), '{}') INTO touched_invoice, touched_batch FROM app.invoice_batches() t;
  SELECT coalesce(array_agg(old.id), '{}') INTO pool FROM (
    SELECT b.id FROM public.remittance_batches b
    WHERE b.status = 'PAID' AND b.paid_on < cutoff AND (b.validated_at AT TIME ZONE 'Europe/Paris')::date < cutoff
      -- Every case of its lines anonymized, none with a payment still to remit: cashed, and in no remittance paid.
      AND NOT EXISTS (
        SELECT 1 FROM public.remittances r JOIN public.remittance_lines l ON l.remittance_id = r.id JOIN public.cases c ON c.id = l.case_id
        WHERE r.batch_id = b.id AND (c.anonymized_at IS NULL OR EXISTS (
          SELECT 1 FROM public.payments p WHERE p.case_id = c.id AND p.status IN ('CASHED', 'RECONCILED')
            AND NOT EXISTS (SELECT 1 FROM public.remittance_lines x JOIN public.remittances y ON y.id = x.remittance_id WHERE x.payment_id = p.id AND y.state = 'PAID'))))
      -- Its payments, and their receipts, as old.
      AND NOT EXISTS (
        SELECT 1 FROM public.remittances r JOIN public.remittance_lines l ON l.remittance_id = r.id JOIN public.payments p ON p.id = l.payment_id
          LEFT JOIN public.receipts q ON q.payment_id = p.id
        WHERE r.batch_id = b.id AND greatest(p.received_on, p.deposited_on, (p.settled_at AT TIME ZONE 'Europe/Paris')::date,
          (p.bounced_at AT TIME ZONE 'Europe/Paris')::date, (q.issued_at AT TIME ZONE 'Europe/Paris')::date) >= cutoff)
      -- No cheque it gave still to be taken back (lot S, reprises).
      AND NOT EXISTS (SELECT 1 FROM public.remittances r JOIN public.remittance_clawbacks k ON k.remitted_id = r.id WHERE r.batch_id = b.id AND k.remittance_id IS NULL)
      -- The invoices it touches and their credit notes as old; none of these waiting to be given back, nor being corrected.
      AND NOT EXISTS (
        SELECT 1 FROM unnest(touched_invoice, touched_batch) t (invoice_id, batch_id)
          JOIN public.billing_documents d ON d.id = t.invoice_id OR d.corrected_id = t.invoice_id
          LEFT JOIN public.credit_note_refunds f ON f.credit_note_id = d.id
        WHERE t.batch_id = b.id AND (d.issued_on >= cutoff OR (f.credit_note_id IS NOT NULL AND f.remittance_id IS NULL)
          OR EXISTS (SELECT 1 FROM public.credit_note_drafts w WHERE w.invoice_id = t.invoice_id AND w.updated_at >= now() - interval '30 days')))
    ORDER BY b.validated_at, b.id LIMIT 1000) old;
  -- A batch tied to one that stays, stays too.
  LOOP
    SELECT coalesce(array_agg(x), '{}') INTO kept FROM unnest(pool) x
    WHERE NOT EXISTS (
      SELECT 1 FROM unnest(touched_invoice, touched_batch) mine (invoice_id, batch_id)
        JOIN unnest(touched_invoice, touched_batch) other (invoice_id, batch_id) ON other.invoice_id = mine.invoice_id
      WHERE mine.batch_id = x AND NOT other.batch_id = ANY (pool));
    EXIT WHEN cardinality(kept) = cardinality(pool);
    pool := kept;
  END LOOP;
  IF cardinality(pool) = 0 THEN
    RETURN 0;
  END IF;
  SELECT coalesce(array_agg(r.id), '{}') INTO gone FROM public.remittances r WHERE r.batch_id = ANY (pool);
  SELECT coalesce(array_agg(DISTINCT t.invoice_id), '{}') INTO invoices FROM unnest(touched_invoice, touched_batch) t (invoice_id, batch_id)
  WHERE t.batch_id = ANY (pool);
  SELECT coalesce(array_agg(l.payment_id), '{}') INTO paid FROM public.remittance_lines l WHERE l.remittance_id = ANY (gone) AND l.payment_id IS NOT NULL;
  -- Leaves first: refunds and lines, then remittances, then the invoices they cite, then the batches; the payments last.
  DELETE FROM public.credit_note_refunds f WHERE f.remittance_id = ANY (gone);
  DELETE FROM public.remittance_clawbacks k WHERE k.remittance_id = ANY (gone) OR k.remitted_id = ANY (gone);
  DELETE FROM public.remittance_lines l WHERE l.remittance_id = ANY (gone);
  DELETE FROM public.remittances r WHERE r.id = ANY (gone);
  PERFORM app.forget_invoices(invoices);
  DELETE FROM public.remittance_batches b WHERE b.id = ANY (pool);
  PERFORM app.forget_payments(paid);
  RETURN cardinality(pool);
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
