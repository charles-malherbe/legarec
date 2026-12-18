-- Comptabilité › Banque, pointage des virements sur les factures (demande de l'utilisateur du 18/12/2026, DECISIONS.md).
-- Additive only: two columns and a timestamp on `bank_transactions`, the CSV format for the imports, two new tables (the
-- journal of each pointing, append-only; the payers learned), two settings of Paramètres techniques › Banque, one kind of
-- notification, and functions. `down.sql`, beside this file, undoes it by hand if ever needed (never run by `migrate`).
--
-- Rules, in order (the engine is `apps/api/src/modules/accounting/rules.ts`, these functions give it its inputs):
--   1. the number or the Legarec reference of an invoice named in the text (case, spaces and dashes ignored) and the amount
--      equal to what is left of it → pointed automatically;
--   2. the exact amount, the payer recognised (an IBAN already learned, or a name very close) and one candidate invoice →
--      pointed automatically;
--   3. several invoices of one debtor, a partial payment or a small gap → proposed, to validate or reject;
--   4. otherwise, not identified.
-- Never automatic while more than one invoice remains a candidate. « Automatique » applies only where a transfer « À
-- rapprocher » of the same amount waits on the case: the application reconciles it (as `app.bank_auto_match` already did
-- for the case references). A new payment is always recorded in the name of a colleague (legal allocation, receipt): such
-- a credit stays a sure proposal, validated in one click. Each validation learns the IBAN of the payer for the debtor.

-- ---------------------------------------------------------------- Columns

ALTER TABLE bank_transactions
  ADD COLUMN match_rule text CHECK (match_rule IN ('CASE_REFERENCE', 'INVOICE_NUMBER', 'KNOWN_PAYER', 'PROPOSAL', 'MANUAL')),
  ADD COLUMN invoice_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(invoice_ids) <= 20),
  ADD COLUMN rules_tried_at timestamptz(3);
GRANT UPDATE (match_rule, invoice_ids, rules_tried_at) ON bank_transactions TO legarec_definer;

-- A CSV export of the bank, when it gives neither CAMT.053 nor OFX.
ALTER TABLE bank_imports DROP CONSTRAINT bank_imports_format_check;
ALTER TABLE bank_imports ADD CONSTRAINT bank_imports_format_check CHECK (format IN ('CAMT053', 'OFX', 'CSV'));

-- ---------------------------------------------------------------- Journal of the pointings
-- Who (null: the application), when, which rule, for which credit, case and invoices: append-only, ten years as the lines.
CREATE TABLE bank_match_events (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  transaction_id uuid NOT NULL,
  case_id uuid,
  creditor_id uuid,
  invoice_ids uuid[] NOT NULL DEFAULT '{}' CHECK (cardinality(invoice_ids) <= 20),
  rule text NOT NULL CHECK (rule IN ('CASE_REFERENCE', 'INVOICE_NUMBER', 'KNOWN_PAYER', 'PROPOSAL', 'MANUAL')),
  action text NOT NULL CHECK (action IN ('AUTO_MATCHED', 'MATCHED', 'REJECTED', 'UNDONE', 'APPLIED', 'NOT_APPLIED')),
  amount_cents bigint NOT NULL,
  actor_id uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT bank_match_events_creditor CHECK ((case_id IS NULL) OR (creditor_id IS NOT NULL))
);
CREATE INDEX bank_match_events_transaction ON bank_match_events (transaction_id, created_at);
CALL app.secure('bank_match_events');
CALL app.append_only('bank_match_events');
CREATE POLICY definer_all ON bank_match_events TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON bank_match_events TO legarec_definer;
-- Written by its functions alone; never naming a case anonymized (`app.bank_event` leaves the case out then).
CREATE POLICY case_not_forgotten_add ON bank_match_events AS RESTRICTIVE FOR INSERT TO legarec_definer WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON bank_match_events AS RESTRICTIVE FOR UPDATE TO legarec_definer USING (case_id IS NULL OR app.case_writable(case_id));

-- ---------------------------------------------------------------- Payers learned
-- The keyed digest of an IBAN (never the IBAN) known to pay for a debtor: learned at each validation by a colleague, and
-- forgotten when that validation is cancelled.
CREATE TABLE bank_payers (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  counterparty_digest bytea NOT NULL CHECK (octet_length(counterparty_digest) = 32),
  debtor_id uuid NOT NULL REFERENCES debtors (id),
  learned_from uuid NOT NULL,
  learned_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT bank_payers_once UNIQUE (counterparty_digest, debtor_id)
);
CREATE INDEX bank_payers_learned ON bank_payers (learned_from);
CALL app.secure('bank_payers');
CREATE POLICY definer_all ON bank_payers TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, DELETE ON bank_payers TO legarec_definer;

-- ---------------------------------------------------------------- Alerts
-- The reading of the account failed, or the consent must be given again: told to the Directors, in the notifications and by
-- e-mail (as the consent ending within ten days, now e-mailed too).
ALTER TYPE notification_kind ADD VALUE 'BANK_FEED_FAILED';
-- Read by its text: a value added to an enum cannot be used in the same transaction.
CREATE POLICY definer_read_bank_failed ON notifications FOR SELECT TO legarec_definer USING (kind::text = 'BANK_FEED_FAILED');

-- What the functions below read.
GRANT SELECT (id, case_id, creditor_id, number, reference, issued_on, due_on, principal_cents, principal_paid_cents) ON case_invoices TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261217170000_accounting, with the two settings of the pointing.
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.telephonie.mode', 'technical.telephonie.archive-host', 'technical.telephonie.archive-port',
    'technical.telephonie.archive-user', 'technical.telephonie.archive-folder', 'technical.telephonie.archive-fingerprint',
    'technical.verification.mode', 'technical.verification.monthly', 'technical.verification.new', 'technical.bodacc.enabled', 'technical.banque.mode',
    'technical.banque.pointage', 'technical.banque.ecart',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;

-- « FA-2026 001 », « fa2026-001 »: the letters and digits alone, in capitals.
CREATE FUNCTION app.norm_ref(value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = pg_catalog AS $$
  SELECT upper(regexp_replace(coalesce(value, ''), '[^0-9A-Za-z]', '', 'g'))
$$;

-- What is left of the principal of an invoice before the transfers « À rapprocher » not yet met on the account: such a
-- transfer is allocated as soon as it is announced, and the credit that brings it must still find the invoice it pays.
CREATE FUNCTION app.invoice_left_before_transfers(target uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (i.principal_cents - i.principal_paid_cents)::bigint + coalesce((
    SELECT sum(a.amount_cents) FROM public.payment_allocations a JOIN public.payments p ON p.id = a.payment_id
    WHERE a.invoice_id = i.id AND a.component = 'PRINCIPAL' AND a.reverses_id IS NULL AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE'
      AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id)), 0)
  FROM public.case_invoices i WHERE i.id = target
$$;

-- One line of the journal, from the credit as it is now (its case, invoices, rule), by whoever acts (null: the application).
CREATE FUNCTION app.bank_event(target uuid, wanted text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.bank_match_events (transaction_id, case_id, creditor_id, invoice_ids, rule, action, amount_cents, actor_id, on_behalf_of_id)
  SELECT t.id, CASE WHEN t.case_id IS NOT NULL AND app.case_writable(t.case_id) THEN t.case_id END,
    CASE WHEN t.case_id IS NOT NULL AND app.case_writable(t.case_id) THEN t.creditor_id END, t.invoice_ids, coalesce(t.match_rule, 'MANUAL'), wanted, t.amount_cents,
    CASE WHEN app.actor_kind() = 'STAFF' THEN app.user_id() END, CASE WHEN app.actor_kind() = 'STAFF' THEN app.on_behalf_of() END
  FROM public.bank_transactions t WHERE t.id = target;
END
$$;

-- ---------------------------------------------------------------- Inputs of the rules
-- For each credit to associate: the invoices still owed of the open cases it may concern (named in its text by their number,
-- their reference or the reference of their case; of a debtor whose IBAN was learned or already matched; of a debtor whose
-- name is close to that of the payer), with what the rules need. The worker (the automatic pointing) reads all cases; a
-- colleague (the proposals), those they read.
CREATE FUNCTION app.bank_rule_inputs(targets uuid[]) RETURNS TABLE (transaction_id uuid, amount_cents bigint, remittance_text text, counterparty text,
  invoice_id uuid, case_id uuid, creditor_id uuid, debtor_id uuid, case_reference text, invoice_number text, invoice_reference text, due_on date,
  left_cents bigint, debtor text, creditor text, by_case_reference boolean, by_iban boolean, name_similarity real, announced boolean, rejected boolean,
  can_act boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  by_worker boolean := app.actor_kind() = 'SYSTEM';
BEGIN
  IF NOT by_worker AND (app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE')) THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY
  WITH credits AS (
    SELECT t.id, t.amount_cents, t.remittance_text, t.counterparty, t.counterparty_digest, app.norm_ref(t.remittance_text) AS norm,
      ARRAY(SELECT DISTINCT upper(m[1]) FROM regexp_matches(t.remittance_text, '(LGR-\d{4}-\d{5})', 'gi') AS m) AS refs
    FROM public.bank_transactions t WHERE t.id = ANY (targets[1:200]) AND t.status = 'TO_MATCH' AND t.amount_cents > 0
  ), open_invoices AS (
    SELECT v.* FROM (
      SELECT i.id, i.case_id, i.creditor_id, c.debtor_id, c.reference AS case_reference, i.number, i.reference, i.due_on,
        app.invoice_left_before_transfers(i.id) AS left_cents, c.officer_id, coalesce(c.deposited_name, x.name) AS name,
        app.norm_ref(i.number) AS norm_number, app.norm_ref(i.reference) AS norm_reference
      FROM public.case_invoices i JOIN public.cases c ON c.id = i.case_id JOIN public.debtors x ON x.id = c.debtor_id
      -- A case settled by a transfer announced still waits for it: only a case lost, or anonymized, is never proposed.
      WHERE c.anonymized_at IS NULL AND c.status <> 'LOST' AND CASE WHEN by_worker THEN true ELSE app.can_read_case(c.officer_id) END
    ) v WHERE v.left_cents > 0
  ), payers AS (
    SELECT k.id AS tx, p.debtor_id FROM credits k JOIN public.bank_payers p ON p.counterparty_digest = k.counterparty_digest
    UNION
    SELECT k.id, c.debtor_id FROM credits k JOIN public.bank_transactions b ON b.counterparty_digest = k.counterparty_digest AND b.status = 'MATCHED'
      JOIN public.cases c ON c.id = b.case_id
  ), pairs AS (
    -- Loose here (any place in the text); `rules.ts` checks each name between separators.
    SELECT k.id AS tx, o.id AS inv FROM credits k JOIN open_invoices o ON length(o.norm_number) >= 3 AND strpos(k.norm, o.norm_number) > 0
    UNION
    SELECT k.id, o.id FROM credits k JOIN open_invoices o ON o.norm_reference <> '' AND strpos(k.norm, o.norm_reference) > 0
    UNION
    SELECT k.id, o.id FROM credits k JOIN open_invoices o ON o.case_reference = ANY (k.refs)
    UNION
    SELECT y.tx, o.id FROM payers y JOIN open_invoices o ON o.debtor_id = y.debtor_id
    UNION
    SELECT k.id, o.id FROM credits k JOIN open_invoices o ON length(k.counterparty) >= 3 AND similarity(lower(unaccent(o.name)), lower(unaccent(k.counterparty))) >= 0.45
  )
  SELECT k.id, k.amount_cents, k.remittance_text, k.counterparty, o.id, o.case_id, o.creditor_id, o.debtor_id, o.case_reference, o.number, o.reference,
    o.due_on, o.left_cents, o.name, cr.name,
    o.case_reference = ANY (k.refs),
    EXISTS (SELECT 1 FROM payers y WHERE y.tx = k.id AND y.debtor_id = o.debtor_id),
    CASE WHEN length(k.counterparty) >= 3 THEN similarity(lower(unaccent(o.name)), lower(unaccent(k.counterparty))) END,
    EXISTS (SELECT 1 FROM public.payments p WHERE p.case_id = o.case_id AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE'
      AND p.amount_cents = k.amount_cents AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id)),
    EXISTS (SELECT 1 FROM public.bank_match_events e WHERE e.transaction_id = k.id AND e.case_id = o.case_id AND e.action = 'REJECTED'),
    CASE WHEN by_worker THEN false ELSE app.can_act_on_case(o.officer_id) END
  FROM (SELECT DISTINCT q.tx, q.inv FROM pairs q) f JOIN credits k ON k.id = f.tx JOIN open_invoices o ON o.id = f.inv
    JOIN public.creditors cr ON cr.id = o.creditor_id
  ORDER BY k.id, o.case_id, o.due_on, o.number
  LIMIT 5000;
END
$$;

-- The worker: the credits to associate that the rules never saw (each once), taken now.
CREATE FUNCTION app.bank_rules_to_try() RETURNS uuid[]
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  taken uuid[];
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  WITH picked AS (
    -- The last 90 days only: « Automatique » turned on later never points what is long past.
    SELECT t.id FROM public.bank_transactions t WHERE t.status = 'TO_MATCH' AND t.amount_cents > 0 AND t.rules_tried_at IS NULL
      AND t.booked_on >= (now() AT TIME ZONE 'Europe/Paris')::date - 90
    ORDER BY t.booked_on, t.id LIMIT 200 FOR UPDATE SKIP LOCKED
  ), marked AS (
    UPDATE public.bank_transactions t SET rules_tried_at = now() FROM picked WHERE t.id = picked.id RETURNING t.id
  )
  SELECT coalesce(array_agg(m.id), '{}') INTO taken FROM marked m;
  RETURN taken;
END
$$;

-- The worker: a sure credit (rules 1 or 2, one candidate) whose transfer « À rapprocher » waits on the case, associated by
-- the application, then reconciled after ten minutes by `app.bank_apply_auto` (« Annuler » until then). Everything is
-- checked again here: false when anything differs (the credit is left to the proposals).
CREATE FUNCTION app.bank_rule_match(target uuid, chosen uuid, invoices uuid[], wanted_rule text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
  found_case record;
  awaited uuid[];
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted_rule NOT IN ('INVOICE_NUMBER', 'KNOWN_PAYER') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF cardinality(invoices) IS DISTINCT FROM 1 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT t.id, t.status, t.amount_cents INTO line FROM public.bank_transactions t WHERE t.id = target FOR UPDATE;
  IF NOT FOUND OR line.status <> 'TO_MATCH' OR line.amount_cents <= 0 THEN
    RETURN false;
  END IF;
  SELECT c.id, c.creditor_id INTO found_case FROM public.cases c
  WHERE c.id = chosen AND c.anonymized_at IS NULL AND c.status <> 'LOST' AND app.case_writable(c.id);
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  -- The invoice is of the case, and the amount is exactly what is left of it (before the transfers announced).
  IF NOT EXISTS (SELECT 1 FROM public.case_invoices i WHERE i.id = invoices[1] AND i.case_id = chosen
      AND app.invoice_left_before_transfers(i.id) = line.amount_cents) THEN
    RETURN false;
  END IF;
  awaited := ARRAY(SELECT p.id FROM public.payments p WHERE p.case_id = chosen AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE'
    AND p.amount_cents = line.amount_cents AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id));
  IF cardinality(awaited) <> 1 THEN
    RETURN false;
  END IF;
  UPDATE public.bank_transactions t SET status = 'PENDING', case_id = chosen, creditor_id = found_case.creditor_id, payment_id = awaited[1], match_kind = 'AUTO',
    match_mode = 'RECONCILE', match_rule = wanted_rule, invoice_ids = coalesce(invoices, '{}'), apply_after = now() + interval '10 minutes', decided_at = now(),
    failure = NULL, version = t.version + 1
  WHERE t.id = target;
  PERFORM app.bank_event(target, 'AUTO_MATCHED');
  RETURN true;
END
$$;

-- ---------------------------------------------------------------- Decided by a colleague
-- « Valider » a proposal, or « Associer » by hand: as `app.bank_match` (20261217170000_accounting), with the rule that led
-- there and the invoices named (of the case chosen), journaled; the IBAN of the payer learned for the debtor of the case.
CREATE FUNCTION app.bank_match_invoices(target uuid, chosen uuid, mode text, expected_amount bigint, expected_version integer, invoices uuid[],
  wanted_rule text) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
  found_case record;
  reserved uuid;
  waiting timestamptz := now() + interval '1 minute';
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF mode IS NULL OR mode NOT IN ('RECONCILE', 'RECORD') OR wanted_rule IS NULL
    OR wanted_rule NOT IN ('CASE_REFERENCE', 'INVOICE_NUMBER', 'KNOWN_PAYER', 'PROPOSAL', 'MANUAL')
    OR (invoices IS NOT NULL AND (cardinality(invoices) NOT BETWEEN 1 AND 20)) THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT t.id, t.status, t.version, t.amount_cents, t.counterparty_digest INTO line FROM public.bank_transactions t WHERE t.id = target FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF line.status <> 'TO_MATCH' OR line.version <> expected_version OR line.amount_cents <> expected_amount OR line.amount_cents <= 0 THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.id, c.creditor_id, c.officer_id, c.debtor_id INTO found_case FROM public.cases c WHERE c.id = chosen AND app.can_read_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(found_case.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT app.case_writable(chosen) THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- Each invoice named is of the case, once.
  IF invoices IS NOT NULL AND (SELECT count(DISTINCT i.id) FROM public.case_invoices i WHERE i.id = ANY (invoices) AND i.case_id = chosen) <> cardinality(invoices) THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF mode = 'RECONCILE' THEN
    SELECT p.id INTO reserved FROM public.payments p
    WHERE p.case_id = chosen AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE' AND p.amount_cents = line.amount_cents
      AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id)
    ORDER BY p.received_on, p.id LIMIT 1;
    IF reserved IS NULL THEN
      PERFORM app.refuse('LG409');
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.payments p WHERE p.case_id = chosen AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE'
      AND p.amount_cents = line.amount_cents AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id)) THEN
    -- The transfer was announced: it is reconciled, never recorded twice.
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.bank_transactions t SET status = 'PENDING', case_id = chosen, creditor_id = found_case.creditor_id, payment_id = reserved, match_kind = 'MANUAL',
    match_mode = mode, match_rule = wanted_rule, invoice_ids = coalesce(invoices, '{}'), apply_after = waiting, decided_by = app.user_id(), on_behalf_of_id = app.on_behalf_of(),
    decided_at = now(), failure = NULL, version = t.version + 1
  WHERE t.id = target;
  IF line.counterparty_digest IS NOT NULL THEN
    INSERT INTO public.bank_payers (counterparty_digest, debtor_id, learned_from, learned_by, on_behalf_of_id)
    VALUES (line.counterparty_digest, found_case.debtor_id, target, app.user_id(), app.on_behalf_of())
    ON CONFLICT ON CONSTRAINT bank_payers_once DO NOTHING;
  END IF;
  PERFORM app.bank_event(target, 'MATCHED');
  PERFORM app.log('BANK_CREDIT_MATCHED', 'case', chosen, '{}'::jsonb);
  RETURN waiting;
END
$$;

-- The former « Associer », kept for the screens of 17/12/2026: a pointing by hand.
CREATE OR REPLACE FUNCTION app.bank_match(target uuid, chosen uuid, mode text, expected_amount bigint, expected_version integer) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RETURN app.bank_match_invoices(target, chosen, mode, expected_amount, expected_version, NULL, 'MANUAL');
END
$$;

-- « Rejeter » a proposal: that case is never proposed again for that credit, which stays to associate.
CREATE FUNCTION app.bank_reject(target uuid, chosen uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
  found_case record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT t.id, t.status, t.version, t.amount_cents INTO line FROM public.bank_transactions t WHERE t.id = target FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF line.status <> 'TO_MATCH' OR line.version <> expected_version THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.id, c.creditor_id INTO found_case FROM public.cases c WHERE c.id = chosen AND app.can_read_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  INSERT INTO public.bank_match_events (transaction_id, case_id, creditor_id, rule, action, amount_cents, actor_id, on_behalf_of_id)
  VALUES (target, found_case.id, found_case.creditor_id, 'PROPOSAL', 'REJECTED', line.amount_cents, app.user_id(), app.on_behalf_of());
  UPDATE public.bank_transactions t SET version = t.version + 1 WHERE t.id = target;
  PERFORM app.log('BANK_PROPOSAL_REJECTED', 'case', found_case.id, '{}'::jsonb);
END
$$;

-- As in 20261217170000_accounting: « Annuler » journaled, the rule and the invoices forgotten, and the IBAN learned by
-- that validation with them.
CREATE OR REPLACE FUNCTION app.bank_unmatch(target uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT t.id, t.status, t.version, t.case_id, c.officer_id INTO line FROM public.bank_transactions t LEFT JOIN public.cases c ON c.id = t.case_id
  WHERE t.id = target FOR UPDATE OF t;
  IF NOT FOUND OR (line.case_id IS NOT NULL AND NOT app.can_read_case(line.officer_id)) THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF line.status <> 'PENDING' OR line.version <> expected_version THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF NOT app.can_act_on_case(line.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM app.bank_event(target, 'UNDONE');
  DELETE FROM public.bank_payers p WHERE p.learned_from = target;
  UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
    match_rule = NULL, invoice_ids = '{}', apply_after = NULL, decided_by = NULL, on_behalf_of_id = NULL, decided_at = NULL, version = t.version + 1
  WHERE t.id = target;
  PERFORM app.log('BANK_MATCH_CANCELLED', 'case', line.case_id, '{}'::jsonb);
END
$$;

-- As in 20261217170000_accounting, journaled.
CREATE OR REPLACE FUNCTION app.bank_applied(target uuid, paid uuid, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_transactions t SET status = 'MATCHED', payment_id = paid, apply_after = NULL, version = t.version + 1
  WHERE t.id = target AND t.status = 'PENDING' AND t.version = expected_version AND t.decided_by = app.user_id()
    AND EXISTS (SELECT 1 FROM public.payments p WHERE p.id = paid AND p.case_id = t.case_id AND p.status = 'RECONCILED' AND p.amount_cents = t.amount_cents);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.bank_event(target, 'APPLIED');
END
$$;

-- As in 20261217170000_accounting, journaled, the rule and the invoices forgotten.
CREATE OR REPLACE FUNCTION app.bank_not_applied(target uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR reason !~ '^[A-Z_]{1,40}$' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = target AND t.status = 'PENDING') THEN
    PERFORM app.bank_event(target, 'NOT_APPLIED');
  END IF;
  UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
    match_rule = NULL, invoice_ids = '{}', apply_after = NULL, failure = reason, version = t.version + 1
  WHERE t.id = target AND t.status = 'PENDING';
END
$$;

-- As in 20261217170000_accounting, the rule « CASE_REFERENCE » written and journaled.
CREATE OR REPLACE FUNCTION app.bank_auto_match() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
  refs text[];
  found_case uuid;
  found_creditor uuid;
  awaited uuid[];
  matched integer := 0;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  FOR line IN SELECT t.id, t.amount_cents, t.remittance_text FROM public.bank_transactions t
    WHERE t.status = 'TO_MATCH' AND t.auto_tried_at IS NULL ORDER BY t.booked_on, t.id LIMIT 1000 FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.bank_transactions t SET auto_tried_at = now() WHERE t.id = line.id;
    CONTINUE WHEN line.amount_cents <= 0;
    refs := ARRAY(SELECT DISTINCT upper(m[1]) FROM regexp_matches(line.remittance_text, '(LGR-\d{4}-\d{5})', 'gi') AS m);
    CONTINUE WHEN cardinality(refs) <> 1;
    SELECT c.id, c.creditor_id INTO found_case, found_creditor FROM public.cases c
    WHERE c.reference = refs[1] AND c.anonymized_at IS NULL AND c.status <> 'LOST';
    CONTINUE WHEN found_case IS NULL;
    awaited := ARRAY(SELECT p.id FROM public.payments p WHERE p.case_id = found_case AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE'
      AND p.amount_cents = line.amount_cents AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id));
    CONTINUE WHEN cardinality(awaited) <> 1;
    UPDATE public.bank_transactions t SET status = 'PENDING', case_id = found_case, creditor_id = found_creditor, payment_id = awaited[1], match_kind = 'AUTO',
      match_mode = 'RECONCILE', match_rule = 'CASE_REFERENCE', apply_after = now() + interval '10 minutes', decided_at = now(), version = t.version + 1
    WHERE t.id = line.id;
    PERFORM app.bank_event(line.id, 'AUTO_MATCHED');
    matched := matched + 1;
  END LOOP;
  RETURN matched;
END
$$;

-- As in 20261217170000_accounting, journaled.
CREATE OR REPLACE FUNCTION app.bank_apply_auto() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  line record;
  applied integer := 0;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  FOR line IN SELECT t.id, t.case_id, t.payment_id, t.amount_cents FROM public.bank_transactions t
    WHERE t.status = 'PENDING' AND t.match_kind = 'AUTO' AND t.apply_after <= now() ORDER BY t.apply_after LIMIT 200 FOR UPDATE SKIP LOCKED
  LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('money:' || line.case_id::text, 0));
    IF app.case_writable(line.case_id) AND EXISTS (SELECT 1 FROM public.payments p WHERE p.id = line.payment_id AND p.case_id = line.case_id
        AND p.status = 'TO_RECONCILE' AND p.amount_cents = line.amount_cents) THEN
      PERFORM app.reconcile_transfer(line.case_id, line.payment_id);
      UPDATE public.bank_transactions t SET status = 'MATCHED', apply_after = NULL, version = t.version + 1 WHERE t.id = line.id;
      PERFORM app.bank_event(line.id, 'APPLIED');
      applied := applied + 1;
    ELSE
      PERFORM app.bank_event(line.id, 'NOT_APPLIED');
      UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
        match_rule = NULL, invoice_ids = '{}', apply_after = NULL, decided_at = NULL, failure = 'CHANGED', version = t.version + 1
      WHERE t.id = line.id;
    END IF;
  END LOOP;
  RETURN applied;
END
$$;

-- ---------------------------------------------------------------- Lists
-- « Virements » by status, the most recent first (500 at most a page): as `app.bank_overview` shows them, with the rule and
-- the invoices of their pointing.
CREATE FUNCTION app.bank_list(wanted text, from_day date, to_day date, size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF (wanted IS NOT NULL AND wanted NOT IN ('TO_MATCH', 'PENDING', 'MATCHED', 'OUT_OF_SCOPE')) OR size NOT BETWEEN 1 AND 500 THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', t.id, 'bookedOn', t.booked_on, 'amount', t.amount_cents, 'counterparty', t.counterparty, 'text', t.remittance_text,
        'source', CASE WHEN t.connection_id IS NULL THEN 'FILE' ELSE 'FEED' END, 'status', t.status, 'version', t.version, 'failure', t.failure,
        'kind', t.match_kind, 'mode', t.match_mode, 'rule', t.match_rule, 'invoiceIds', to_jsonb(t.invoice_ids), 'applyAfter', t.apply_after,
        'decidedAt', t.decided_at, 'decidedBy', (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = t.decided_by),
        'caseId', t.case_id, 'reference', c.reference, 'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END)
      ORDER BY t.booked_on DESC, t.id DESC)
    FROM (SELECT * FROM public.bank_transactions y
      WHERE (wanted IS NULL OR y.status = wanted) AND (from_day IS NULL OR y.booked_on >= from_day) AND (to_day IS NULL OR y.booked_on <= to_day)
      ORDER BY y.booked_on DESC, y.id DESC LIMIT size) t
      LEFT JOIN public.cases c ON c.id = t.case_id LEFT JOIN public.debtors x ON x.id = c.debtor_id
    WHERE t.case_id IS NULL OR app.can_read_case(c.officer_id)), '[]');
END
$$;

-- « Factures impayées »: what is left of each invoice of the open cases read, and its days late (Paris), the oldest first.
CREATE FUNCTION app.bank_unpaid_invoices(size integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF size NOT BETWEEN 1 AND 2000 THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', v.id, 'caseId', v.case_id, 'caseReference', v.case_reference, 'number', v.number, 'reference', v.reference,
        'debtor', v.debtor, 'creditor', v.creditor, 'issuedOn', v.issued_on, 'dueOn', v.due_on, 'principal', v.principal_cents, 'left', v.left_cents,
        'daysLate', greatest(today - v.due_on, 0)) ORDER BY v.due_on, v.number)
    FROM (
      SELECT i.id, i.case_id, c.reference AS case_reference, i.number, i.reference, coalesce(c.deposited_name, x.name) AS debtor, cr.name AS creditor,
        i.issued_on, i.due_on, i.principal_cents, (i.principal_cents - i.principal_paid_cents) AS left_cents
      FROM public.case_invoices i JOIN public.cases c ON c.id = i.case_id JOIN public.debtors x ON x.id = c.debtor_id JOIN public.creditors cr ON cr.id = i.creditor_id
      WHERE i.principal_paid_cents < i.principal_cents AND c.anonymized_at IS NULL AND c.status NOT IN ('LOST', 'SETTLED') AND app.can_read_case(c.officer_id)
      ORDER BY i.due_on, i.number LIMIT size) v), '[]');
END
$$;

-- « Exporter le rapprochement » for the accountant: the lines of the period (Paris), with their pointing and its last word
-- (who, when, rule). The invoices by their number and reference, never anything else of the debtor than the name read.
CREATE FUNCTION app.bank_reconciliation(from_day date, to_day date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF from_day IS NULL OR to_day IS NULL OR to_day < from_day OR to_day - from_day > 400 THEN
    PERFORM app.refuse('22023');
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('bookedOn', t.booked_on, 'amount', t.amount_cents, 'counterparty', t.counterparty, 'text', t.remittance_text,
        'status', t.status, 'rule', t.match_rule, 'kind', t.match_kind, 'caseReference', c.reference,
        'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, 'creditor', cr.name,
        'invoices', (SELECT string_agg(i.number || ' (' || i.reference || ')', ', ' ORDER BY i.due_on, i.number) FROM public.case_invoices i WHERE i.id = ANY (t.invoice_ids)),
        'decidedBy', (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = e.actor_id),
        'decidedAt', e.created_at, 'lastAction', e.action)
      ORDER BY t.booked_on, t.id)
    FROM public.bank_transactions t
      LEFT JOIN public.cases c ON c.id = t.case_id LEFT JOIN public.debtors x ON x.id = c.debtor_id LEFT JOIN public.creditors cr ON cr.id = t.creditor_id
      LEFT JOIN LATERAL (SELECT y.actor_id, y.created_at, y.action FROM public.bank_match_events y WHERE y.transaction_id = t.id
        ORDER BY y.created_at DESC LIMIT 1) e ON true
    WHERE t.booked_on BETWEEN from_day AND to_day AND (t.case_id IS NULL OR app.can_read_case(c.officer_id))), '[]');
END
$$;

-- ---------------------------------------------------------------- Alerts
-- The reading failed (code of `syncBank`), or the consent must be given again: each Director in office is told once per
-- failure, until a reading succeeds again (`failure` emptied). Too many readings for now (BANK_LIMIT) tells nobody.
CREATE FUNCTION app.tell_bank_failure(target uuid, code text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  before text;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR code !~ '^[A-Z_]{1,40}$' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT b.failure INTO before FROM public.bank_connections b WHERE b.id = target;
  IF NOT FOUND OR before IS NOT NULL OR code = 'BANK_LIMIT' THEN
    RETURN false;
  END IF;
  -- `target_id` names an account (a foreign key to `users`, required): the Director, never the connection.
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id)
  SELECT u.id, 'BANK_FEED_FAILED'::public.notification_kind, u.id, u.id FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE';
  RETURN true;
END
$$;

-- As in 20261217170000_accounting, without the connection as `target_id` (a foreign key to `users`): the notice ten days
-- before the end of the consent failed there, and the reading of the account with it.
CREATE OR REPLACE FUNCTION app.tell_bank_consent(target uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_connections b SET renewal_told_at = now()
  WHERE b.id = target AND b.status = 'ACTIVE' AND b.renewal_told_at IS NULL AND b.consent_until <= (now() AT TIME ZONE 'Europe/Paris')::date + 10;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id)
  SELECT u.id, 'BANK_CONSENT_ENDING'::public.notification_kind, u.id, u.id FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE';
  RETURN true;
END
$$;

-- As in 20261209150000_director_alerts_by_email, with the alerts of the bank (the reading failed, the consent ends).
CREATE OR REPLACE FUNCTION app.queue_director_alerts() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  queued integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('director-alerts', 0));
  WITH taken AS (
    UPDATE public.notifications n SET emailed_at = now() FROM public.users d
    WHERE n.user_id = d.id AND d.role = 'DIRECTOR' AND d.status = 'ACTIVE'
      AND n.kind::text IN ('SUPPORT_ACTION', 'DEBTOR_ACCESS_ALERT', 'BANK_FEED_FAILED', 'BANK_CONSENT_ENDING') AND n.emailed_at IS NULL
      AND n.created_at > now() - interval '1 day'
      AND (n.kind::text IN ('DEBTOR_ACCESS_ALERT', 'BANK_FEED_FAILED', 'BANK_CONSENT_ENDING') OR n.actor_id IS DISTINCT FROM d.id)
    RETURNING d.id AS director, n.kind::text AS kind
  ), queued_rows AS (
    INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
    SELECT app.uuid_v7(), 'email', 'director-alert',
      jsonb_build_object('support', count(*) FILTER (WHERE t.kind = 'SUPPORT_ACTION'), 'debtorAccess', bool_or(t.kind = 'DEBTOR_ACCESS_ALERT'),
        'bankFailed', bool_or(t.kind = 'BANK_FEED_FAILED'), 'bankConsent', bool_or(t.kind = 'BANK_CONSENT_ENDING')),
      'STAFF', t.director
    FROM taken t GROUP BY t.director
    RETURNING 1
  )
  SELECT count(*)::integer INTO queued FROM queued_rows;
  RETURN queued;
END
$$;

-- ---------------------------------------------------------------- Retention
-- The journal and the payers learned go with the lines they speak of (ten years, `app.purge_accounting_lines`).
CREATE FUNCTION app.purge_bank_match_events() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed integer;
  more integer;
BEGIN
  IF app.setting('job') IS DISTINCT FROM 'retention' THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM set_config('app.purging', 'bank_match_events', true);
  DELETE FROM public.bank_match_events e WHERE NOT EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = e.transaction_id)
    AND e.created_at < now() - interval '10 years';
  GET DIAGNOSTICS removed = ROW_COUNT;
  PERFORM set_config('app.purging', '', true);
  DELETE FROM public.bank_payers p WHERE NOT EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = p.learned_from)
    AND p.created_at < now() - interval '10 years';
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN removed + more;
END
$$;

-- As in 20261217170000_accounting, the journal and the payers with the lines (with the rights of the retention).
CREATE OR REPLACE FUNCTION app.purge_accounting_lines() RETURNS integer
LANGUAGE plpgsql VOLATILE SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed integer := 0;
  more integer;
BEGIN
  IF current_user <> 'legarec_retention' THEN
    PERFORM app.refuse('42501');
  END IF;
  DELETE FROM public.bank_transactions t WHERE t.booked_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years';
  GET DIAGNOSTICS removed = ROW_COUNT;
  removed := removed + app.purge_bank_match_events();
  DELETE FROM public.commission_lines l WHERE l.paid_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years';
  GET DIAGNOSTICS more = ROW_COUNT;
  removed := removed + more;
  DELETE FROM public.commission_drafts d WHERE d.covers_until < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years'
    AND NOT EXISTS (SELECT 1 FROM public.commission_lines l WHERE l.draft_id = d.id);
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN removed + more;
END
$$;

REVOKE ALL ON FUNCTION app.norm_ref(text), app.invoice_left_before_transfers(uuid), app.bank_event(uuid, text), app.bank_rule_inputs(uuid[]), app.bank_rules_to_try(),
  app.bank_rule_match(uuid, uuid, uuid[], text), app.bank_match_invoices(uuid, uuid, text, bigint, integer, uuid[], text), app.bank_reject(uuid, uuid, integer),
  app.bank_list(text, date, date, integer), app.bank_unpaid_invoices(integer), app.bank_reconciliation(date, date), app.tell_bank_failure(uuid, text),
  app.purge_bank_match_events() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.bank_rule_inputs(uuid[]), app.bank_match_invoices(uuid, uuid, text, bigint, integer, uuid[], text),
  app.bank_reject(uuid, uuid, integer), app.bank_list(text, date, date, integer), app.bank_unpaid_invoices(integer), app.bank_reconciliation(date, date)
  TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.bank_rule_inputs(uuid[]), app.bank_rules_to_try(), app.bank_rule_match(uuid, uuid, uuid[], text),
  app.tell_bank_failure(uuid, text) TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.purge_bank_match_events() TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
