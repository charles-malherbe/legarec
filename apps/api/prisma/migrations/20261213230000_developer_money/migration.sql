-- Question 410 (answer of the user of 11/12/2026): the Developer under the administrative delegation acts on the cases he reads
-- for the Director as the Responsable du recouvrement does, payment plans and payments included. 20261211210000_developer_acts_on_cases
-- opened app.can_act_on_case to him, but app.money_case still refused the Developer by his role, whatever his delegation:
-- app.record_payment, app.change_payment and app.ask_plan answered 403 to him (POST /staff/cases/:id/payments,
-- PUT /staff/cases/:id/payments/:paymentId, POST /staff/payment-plans). And a payment made final draws the number of its
-- receipt (app.issue_receipt), which app.next_number refused him as well.
--
-- What does not change: never a case of a Director (app.reads_as_delegate), never without the delegation nor once it is
-- withdrawn (app.on_behalf_of() then refuses), nothing on an anonymized case (409), one change of money at a time per case (the
-- advisory lock), the validation of a long plan by the Responsable alone (app.decide_plan, question 86), the bank accounts of
-- the creditors, the erasure of a debtor (question 248). Every row, event and audit line these functions write keeps the
-- Developer as the one who acted and the Director in on_behalf_of_id (app.on_behalf_of()): payments, payment_plans,
-- remittance_clawbacks, app.add_case_event and app.log.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261126180000_case_retention, and the Developer too: only while he acts with the administrative delegation, and only
-- on a case app.can_act_on_case gives him (without an officer, of a claims officer or of the manager; never one of a Director).
CREATE OR REPLACE FUNCTION app.money_case(target uuid, OUT creditor_id uuid, OUT debtor_id uuid, OUT officer_id uuid, OUT mandate_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() IS NULL
    OR (app.staff_role() = 'DEVELOPER' AND NOT app.reads_as_delegate(NULL)) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.creditor_id, c.debtor_id, c.officer_id, c.mandate_id INTO creditor_id, debtor_id, officer_id, mandate_id
  FROM public.cases c WHERE c.id = target AND app.can_act_on_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT app.case_writable(target) THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('money:' || target::text, 0));
END
$$;

-- As in 20261125110000_foundation, and the number of a receipt for the Developer acting with the administrative delegation: drawn
-- by app.issue_receipt once app.money_case has let him act on the case. Every other number stays refused to him.
CREATE OR REPLACE FUNCTION app.next_number(wanted text, OUT for_year integer, OUT number integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'SYSTEM')
    OR (app.staff_role() = 'DEVELOPER' AND NOT (wanted = 'RECEIPT' AND app.reads_as_delegate(NULL))) THEN
    RAISE EXCEPTION 'number refused' USING ERRCODE = 'insufficient_privilege';
  END IF;
  for_year := extract(year FROM now() AT TIME ZONE 'Europe/Paris');
  INSERT INTO public.number_sequences AS s (kind, year, last_value) VALUES (wanted, for_year, 1)
  ON CONFLICT (kind, year) DO UPDATE SET last_value = s.last_value + 1
  RETURNING last_value INTO number;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
