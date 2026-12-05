-- Question 249 : le PDF d'une facture de commission imprimait le cabinet et le client du jour de l'impression ; il imprime
-- désormais ceux du jour de la validation du reversement, gardés avec la facture (`snapshot`), comme un avoir ou une facture
-- saisie à la main. Les factures déjà émises n'ont rien de gardé : leur PDF reste celui du jour.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261206120000_remittance_clawbacks, with the firm of the day (NULL while one of its values is empty or between
-- brackets: the PDF then reads the firm of the day it is printed) and the client kept on the invoice of commission.
DROP FUNCTION app.validate_remittances(date, jsonb, uuid[], text[]);
CREATE FUNCTION app.validate_remittances(until date, expected jsonb, retained_ids uuid[], reasons text[], firm jsonb) RETURNS uuid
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
    OR (SELECT count(DISTINCT x) FROM unnest(retained_ids) x) <> cardinality(retained_ids)
    OR (firm IS NOT NULL AND jsonb_typeof(firm) IS DISTINCT FROM 'object') THEN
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
      -- The firm and the client as they are today, kept with the invoice (question 249), as an invoice typed by hand.
      INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, net_cents, vat_cents, gross_cents, snapshot, created_by, on_behalf_of_id)
      VALUES (invoice, 'INVOICE', 'FA-' || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0'), item.creditor_id, (now() AT TIME ZONE 'Europe/Paris')::date,
        item.fee_net_cents, item.fee_vat_cents, item.fee_net_cents + item.fee_vat_cents,
        jsonb_strip_nulls(jsonb_build_object('firm', firm, 'client', (SELECT jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name),
          'address', c.address, 'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number) FROM public.creditors c WHERE c.id = item.creditor_id))),
        app.user_id(), app.on_behalf_of());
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

REVOKE ALL ON FUNCTION app.validate_remittances(date, jsonb, uuid[], text[], jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.validate_remittances(date, jsonb, uuid[], text[], jsonb) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
