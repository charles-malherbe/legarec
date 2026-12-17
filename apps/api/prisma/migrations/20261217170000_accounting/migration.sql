-- Comptabilité (demande de l'utilisateur du 17/12/2026 : « Ajouter page Comptabilité dans pilotage, section Commission pour
-- émettre une facture de x % du montant payé par le débiteurs au créancier + autre section relier à la banque qui lit et
-- associe la réception de montant à un règlements débiteurs »). Réponses du 17/12/2026 (DECISIONS.md) :
--   * Commission sur « Tous les paiements », à partir d'une « Date de bascule » choisie par le Directeur (Paramètres ›
--     Facturation) : un paiement devenu définitif ce jour-là ou après est reversé en entier (plus d'honoraires retenus, les
--     frais d'ouverture restent retenus comme avant) et sa commission est facturée à part ; avant, rien ne change. Un
--     paiement relève d'un seul régime, par la date (Paris) où il est devenu définitif : deux déclencheurs refusent qu'un
--     même paiement soit à la fois retenu et facturé.
--   * « Mensuelle par créancier » : chaque jour, le worker prépare (ou complète) un brouillon par créancier avec les paiements
--     définitifs jusqu'à la fin du mois précédent ; un collaborateur le relit puis l'émet : facture FA- de la suite des
--     factures, PDF, envoi et avoirs de Facturation. Un chèque impayé après la facture : reprise (ligne négative) dans le
--     brouillon suivant.
--   * Banque : lecture seule du compte dédié, par un prestataire DSP2 (GoCardless Bank Account Data) ou par un relevé
--     importé (CAMT.053, OFX). Un crédit sûr (référence LGR- du texte, un seul dossier, un seul virement « À rapprocher » du
--     même montant) est rapproché automatiquement après 10 minutes ; une association validée à la main, après une minute ;
--     jusque-là, « Annuler ». Rapprocher passe par le même code que « Rapprocher » de la fiche (quittance comprise).

-- ---------------------------------------------------------------- The switch-over
-- Each choice of the Director, kept: the last one rules. Null: no switch-over (fees withheld as before).
CREATE TABLE commission_switches (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  switch_on date,
  set_by uuid NOT NULL REFERENCES users (id),
  set_at timestamptz(3) NOT NULL DEFAULT clock_timestamp()
);
CALL app.secure('commission_switches');
CALL app.append_only('commission_switches');
CREATE POLICY definer_all ON commission_switches TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT ON commission_switches TO legarec_definer;

-- ---------------------------------------------------------------- Commission invoices
-- One open draft per creditor (no invoice yet), completed every day by the worker; issued, it names its invoice. The invoice
-- is not a foreign key: invoices go after ten years by their own purge.
CREATE TABLE commission_drafts (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  creditor_id uuid NOT NULL REFERENCES creditors (id),
  covers_until date NOT NULL,
  prepared_at timestamptz(3) NOT NULL DEFAULT now(),
  invoice_id uuid,
  issued_at timestamptz(3),
  issued_by uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  CONSTRAINT commission_drafts_issued CHECK ((invoice_id IS NULL) = (issued_at IS NULL) AND (issued_at IS NULL) = (issued_by IS NULL))
);
CREATE UNIQUE INDEX commission_drafts_open ON commission_drafts (creditor_id) WHERE invoice_id IS NULL;
CREATE INDEX commission_drafts_issued_at ON commission_drafts (issued_at DESC) WHERE invoice_id IS NOT NULL;

-- A payment once (COMMISSION), and taken back once if its cheque bounced after the invoice (CLAWBACK). The payment is not a
-- foreign key either: payments go after ten years by their own purge.
CREATE TABLE commission_lines (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  draft_id uuid NOT NULL REFERENCES commission_drafts (id),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  payment_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('COMMISSION', 'CLAWBACK')),
  paid_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  rate_bp integer NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  commission_cents bigint NOT NULL,
  billing_line_id uuid,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT commission_lines_sign CHECK ((kind = 'COMMISSION' AND commission_cents >= 0) OR (kind = 'CLAWBACK' AND commission_cents <= 0)),
  CONSTRAINT commission_lines_once UNIQUE (payment_id, kind)
);
CREATE INDEX commission_lines_draft ON commission_lines (draft_id);
CREATE INDEX commission_lines_case ON commission_lines (case_id);
CALL app.secure('commission_drafts');
CALL app.secure('commission_lines');
CREATE POLICY definer_all ON commission_drafts TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON commission_lines TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE (covers_until, invoice_id, issued_at, issued_by, on_behalf_of_id), DELETE ON commission_drafts TO legarec_definer;
GRANT SELECT, INSERT, UPDATE (billing_line_id), DELETE ON commission_lines TO legarec_definer;
CREATE POLICY case_not_forgotten_add ON commission_lines AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON commission_lines AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));

-- ---------------------------------------------------------------- The bank
-- Read-only: the dedicated account, through a provider (consent of the bank, 90 days) or a statement imported. One
-- connection in force at most.
CREATE TABLE bank_connections (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  provider text NOT NULL CHECK (provider IN ('GOCARDLESS', 'SIMULATED')),
  institution text NOT NULL CHECK (institution ~ '^[A-Za-z0-9_-]{2,100}$'),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACTIVE', 'EXPIRED', 'REVOKED', 'FAILED')),
  requisition_ref text CHECK (length(requisition_ref) BETWEEN 1 AND 100),
  account_ref text CHECK (length(account_ref) BETWEEN 1 AND 100),
  -- The page of the bank, https; the simulated provider sends back to the page of the firm, http in development.
  link text CHECK ((link ~ '^https://' OR (provider = 'SIMULATED' AND link ~ '^http://')) AND length(link) <= 2000),
  consent_until date,
  last_synced_at timestamptz(3),
  renewal_told_at timestamptz(3),
  failure text CHECK (failure ~ '^[A-Z_]{1,40}$'),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  ended_at timestamptz(3),
  ended_by uuid REFERENCES users (id)
);
CREATE UNIQUE INDEX bank_connections_live ON bank_connections ((true)) WHERE status IN ('PENDING', 'ACTIVE');

CREATE TABLE bank_imports (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  format text NOT NULL CHECK (format IN ('CAMT053', 'OFX')),
  sha256 bytea NOT NULL CHECK (octet_length(sha256) = 32),
  transactions integer NOT NULL CHECK (transactions >= 0),
  duplicates integer NOT NULL CHECK (duplicates >= 0),
  created_by uuid NOT NULL REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);

-- What is kept of a line of the account (minimisation): its identifier at the bank, its day, its amount, the name of the
-- other party, the text of the transfer, and a keyed digest of the IBAN of the other party (never the IBAN). A credit goes
-- TO_MATCH → PENDING (an association waiting for its minute, or ten for an automatic one; « Annuler » puts it back) →
-- MATCHED (a payment of the case, reconciled); or OUT_OF_SCOPE (« Hors recouvrement »). The payment is not a foreign key:
-- payments go after ten years by their own purge, and these lines with them.
CREATE TABLE bank_transactions (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  connection_id uuid REFERENCES bank_connections (id),
  import_id uuid REFERENCES bank_imports (id),
  fingerprint text NOT NULL UNIQUE CHECK (length(fingerprint) BETWEEN 3 AND 200),
  booked_on date NOT NULL,
  amount_cents bigint NOT NULL CHECK (amount_cents <> 0 AND abs(amount_cents) < 10000000000000),
  counterparty text NOT NULL DEFAULT '' CHECK (length(counterparty) <= 140),
  remittance_text text NOT NULL DEFAULT '' CHECK (length(remittance_text) <= 500),
  counterparty_digest bytea CHECK (octet_length(counterparty_digest) = 32),
  status text NOT NULL DEFAULT 'TO_MATCH' CHECK (status IN ('TO_MATCH', 'PENDING', 'MATCHED', 'OUT_OF_SCOPE')),
  case_id uuid,
  creditor_id uuid,
  payment_id uuid,
  match_kind text CHECK (match_kind IN ('AUTO', 'MANUAL')),
  match_mode text CHECK (match_mode IN ('RECONCILE', 'RECORD')),
  apply_after timestamptz(3),
  auto_tried_at timestamptz(3),
  decided_by uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  decided_at timestamptz(3),
  failure text CHECK (failure ~ '^[A-Z_]{1,40}$'),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT bank_transactions_source CHECK ((connection_id IS NULL) <> (import_id IS NULL)),
  CONSTRAINT bank_transactions_creditor CHECK ((case_id IS NULL) OR (creditor_id IS NOT NULL)),
  CONSTRAINT bank_transactions_state CHECK (
    CASE status
      WHEN 'TO_MATCH' THEN case_id IS NULL AND payment_id IS NULL AND match_kind IS NULL AND apply_after IS NULL
      WHEN 'OUT_OF_SCOPE' THEN case_id IS NULL AND payment_id IS NULL AND match_kind IS NULL AND apply_after IS NULL
      WHEN 'PENDING' THEN case_id IS NOT NULL AND amount_cents > 0 AND match_kind IS NOT NULL AND match_mode IS NOT NULL AND apply_after IS NOT NULL
        AND (match_mode = 'RECORD') = (payment_id IS NULL)
      ELSE case_id IS NOT NULL AND amount_cents > 0 AND payment_id IS NOT NULL AND match_kind IS NOT NULL
    END)
);
CREATE UNIQUE INDEX bank_transactions_payment ON bank_transactions (payment_id) WHERE payment_id IS NOT NULL;
CREATE INDEX bank_transactions_booked ON bank_transactions (booked_on DESC, id DESC);
CREATE INDEX bank_transactions_waiting ON bank_transactions (apply_after) WHERE status = 'PENDING';
CREATE INDEX bank_transactions_case ON bank_transactions (case_id) WHERE case_id IS NOT NULL;
CREATE INDEX bank_transactions_digest ON bank_transactions (counterparty_digest) WHERE counterparty_digest IS NOT NULL AND status = 'MATCHED';

CALL app.secure('bank_connections');
CALL app.secure('bank_imports');
CALL app.secure('bank_transactions');
CREATE POLICY definer_all ON bank_connections TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON bank_imports TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON bank_transactions TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE (status, requisition_ref, account_ref, link, consent_until, last_synced_at, renewal_told_at, failure, ended_at, ended_by)
  ON bank_connections TO legarec_definer;
GRANT SELECT, INSERT, UPDATE (transactions, duplicates) ON bank_imports TO legarec_definer;
GRANT SELECT, INSERT, UPDATE (status, case_id, creditor_id, payment_id, match_kind, match_mode, apply_after, auto_tried_at, decided_by, on_behalf_of_id,
  decided_at, failure, version) ON bank_transactions TO legarec_definer;
CREATE POLICY case_not_forgotten_add ON bank_transactions AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON bank_transactions AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));
-- Ten years, as the payments (DECISIONS.md): then the retention removes them.
CREATE POLICY retention_purge ON bank_transactions FOR DELETE TO legarec_retention USING (booked_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years');
CREATE POLICY retention_read ON bank_transactions FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, booked_on), DELETE ON bank_transactions TO legarec_retention;
CREATE POLICY retention_purge ON commission_lines FOR DELETE TO legarec_retention USING (paid_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years');
CREATE POLICY retention_read ON commission_lines FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, draft_id, paid_on), DELETE ON commission_lines TO legarec_retention;
CREATE POLICY retention_purge ON commission_drafts FOR DELETE TO legarec_retention USING (covers_until < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years');
CREATE POLICY retention_read ON commission_drafts FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, covers_until), DELETE ON commission_drafts TO legarec_retention;

-- The keys of GoCardless Bank Account Data, typed in Secrets et clés.
ALTER TYPE secret_name ADD VALUE 'GOCARDLESS_SECRET_ID' AFTER 'HUNTER_API_KEY';
ALTER TYPE secret_name ADD VALUE 'GOCARDLESS_SECRET_KEY' AFTER 'GOCARDLESS_SECRET_ID';
-- The consent of the bank ends within ten days: told to the Directors, once per connection.
ALTER TYPE notification_kind ADD VALUE 'BANK_CONSENT_ENDING';
CREATE POLICY definer_read_bank ON notifications FOR SELECT TO legarec_definer USING (kind::text = 'BANK_CONSENT_ENDING');

-- What the functions below read.
GRANT SELECT (id, case_id, creditor_id, method, amount_cents, status, received_on, settled_at, settled_in_litigation, version) ON payments TO legarec_definer;
GRANT SELECT (id, case_id, plan_id, amount_cents, due_on) ON installments TO legarec_definer;
GRANT SELECT (id, status) ON payment_plans TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As in 20261217160000_bodacc_debtors, with the mode of the reading of the bank.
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
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;

-- The day a payment became final, in Paris: the one that decides its regime.
CREATE FUNCTION app.settled_day(settled timestamptz) RETURNS date
LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (settled AT TIME ZONE 'Europe/Paris')::date
$$;

-- The switch-over in force, or null.
CREATE FUNCTION app.commission_switch() RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.switch_on FROM public.commission_switches s ORDER BY s.set_at DESC, s.id DESC LIMIT 1
$$;

-- As in 20261126130000_partner_payouts, with the switch-over: a payment final on that day or after keeps all of its amount
-- (fee 0): its commission is invoiced apart. The opening fee of a case stays withheld, as before.
CREATE OR REPLACE FUNCTION app.remittance_core(until date, only_creditor uuid)
RETURNS TABLE (creditor_id uuid, case_id uuid, payment_id uuid, kind remittance_line_kind, amount_cents bigint, fee_net_cents bigint, has_mandate boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH switch AS (SELECT app.commission_switch() AS day), paid AS (
    SELECT p.id, p.case_id, p.creditor_id, p.amount_cents::bigint AS amount, m.id IS NOT NULL AS has_mandate,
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

-- As in 20261206160000_invoice_identity, without a line at 0 € once the payments of a creditor withhold nothing.
CREATE OR REPLACE FUNCTION app.validate_remittances(until date, expected jsonb, retained_ids uuid[], reasons text[], firm jsonb) RETURNS uuid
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
      FROM jsonb_to_recordset(sources) AS s (creditor_id uuid, kind remittance_line_kind, fee_net_cents bigint) WHERE s.creditor_id = item.creditor_id GROUP BY s.kind
        -- After the switch-over a payment withholds nothing: no line of honoraires at 0 €.
        HAVING sum(s.fee_net_cents) <> 0;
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



-- What Paramètres › Facturation shows: the switch-over, who set it, and the days it may still take.
CREATE FUNCTION app.commission_switch_state() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  last_one record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.switch_on, s.set_at, u.first_name || ' ' || u.last_name AS by_name INTO last_one
  FROM public.commission_switches s JOIN public.users u ON u.id = s.set_by ORDER BY s.set_at DESC, s.id DESC LIMIT 1;
  RETURN jsonb_build_object(
    'switchOn', last_one.switch_on,
    'setAt', last_one.set_at,
    'setBy', last_one.by_name,
    -- Not before the day after the last payment whose fee a remittance withheld.
    'earliest', (SELECT max(app.settled_day(p.settled_at)) + 1 FROM public.remittance_lines r JOIN public.payments p ON p.id = r.payment_id
      WHERE r.kind = 'PAYMENT' AND r.fee_net_cents <> 0),
    -- Not after the first payment already in a commission.
    'latest', (SELECT min(l.paid_on) FROM public.commission_lines l WHERE l.kind = 'COMMISSION'),
    'invoiced', EXISTS (SELECT 1 FROM public.commission_lines l)
  );
END
$$;

-- « Date de bascule » (Paramètres › Facturation): the Director alone, in their own name; `expected` = the day shown (409
-- when it changed since). Never a day that would put a payment in both regimes: not on or before a payment whose fee a
-- remittance withheld, not after a payment already in a commission, and no removal once a commission exists.
CREATE FUNCTION app.set_commission_switch(wanted date, expected date) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  current_day date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() IS DISTINCT FROM 'DIRECTOR' OR app.on_behalf_of() IS NOT NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  current_day := app.commission_switch();
  IF current_day IS DISTINCT FROM expected OR wanted IS NOT DISTINCT FROM current_day THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF wanted IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.commission_lines) THEN
      PERFORM app.refuse('LG409');
    END IF;
  ELSE
    IF wanted < date '2020-01-01' OR wanted > (now() AT TIME ZONE 'Europe/Paris')::date + 366 THEN
      PERFORM app.refuse('22023');
    END IF;
    IF EXISTS (SELECT 1 FROM public.remittance_lines r JOIN public.payments p ON p.id = r.payment_id
        WHERE r.kind = 'PAYMENT' AND r.fee_net_cents <> 0 AND app.settled_day(p.settled_at) >= wanted)
      OR EXISTS (SELECT 1 FROM public.commission_lines l WHERE l.kind = 'COMMISSION' AND l.paid_on < wanted) THEN
      PERFORM app.refuse('LG409');
    END IF;
  END IF;
  INSERT INTO public.commission_switches (switch_on, set_by) VALUES (wanted, app.user_id());
  IF wanted IS NULL THEN
    PERFORM app.log('COMMISSION_SWITCH_CLEARED', NULL, NULL, '{}'::jsonb);
  ELSE
    PERFORM app.log('COMMISSION_SWITCH_SET', NULL, NULL, jsonb_build_object('day', to_char(wanted, 'YYYY-MM-DD')));
  END IF;
END
$$;

-- The worker, every day: the payments final from the switch-over to `until` (the end of the last month), not yet in a
-- commission nor withheld by a remittance, added to the open draft of their creditor (made if none); and the reprise of a
-- commission already invoiced whose cheque came back unpaid. Under the lock of the remittances. Returns the lines added.
CREATE FUNCTION app.prepare_commissions(until date) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  switch_day date;
  added integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  switch_day := app.commission_switch();
  IF switch_day IS NULL OR until IS NULL OR until < switch_day THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  -- One statement (nobody may make a table, not even a temporary one): what is due, the open draft of each creditor, its lines.
  WITH due AS (
    SELECT p.creditor_id, p.case_id, p.id AS payment_id, 'COMMISSION'::text AS kind, app.settled_day(p.settled_at) AS paid_on, p.amount_cents::bigint AS amount,
      x.rate, round(p.amount_cents::numeric * x.rate / 10000)::bigint AS commission
    FROM public.payments p JOIN public.cases c ON c.id = p.case_id JOIN public.mandates m ON m.id = c.mandate_id
      CROSS JOIN LATERAL (SELECT CASE WHEN coalesce(p.settled_in_litigation, c.status = 'LITIGATION') THEN m.litigation_rate_bp ELSE m.amicable_rate_bp END AS rate) x
    WHERE p.status IN ('CASHED', 'RECONCILED') AND p.settled_at IS NOT NULL
      AND app.settled_day(p.settled_at) BETWEEN switch_day AND until
      AND NOT EXISTS (SELECT 1 FROM public.commission_lines l WHERE l.payment_id = p.id AND l.kind = 'COMMISSION')
      AND NOT EXISTS (SELECT 1 FROM public.remittance_lines r WHERE r.payment_id = p.id AND r.kind = 'PAYMENT' AND r.fee_net_cents <> 0)
    UNION ALL
    SELECT l.creditor_id, l.case_id, l.payment_id, 'CLAWBACK', l.paid_on, l.amount_cents, l.rate_bp, -l.commission_cents
    FROM public.commission_lines l JOIN public.commission_drafts d ON d.id = l.draft_id JOIN public.payments p ON p.id = l.payment_id
    WHERE l.kind = 'COMMISSION' AND d.invoice_id IS NOT NULL AND p.status = 'BOUNCED'
      AND NOT EXISTS (SELECT 1 FROM public.commission_lines k WHERE k.payment_id = l.payment_id AND k.kind = 'CLAWBACK')
  ), opened AS (
    INSERT INTO public.commission_drafts (creditor_id, covers_until)
    SELECT DISTINCT d.creditor_id, until FROM due d
    ON CONFLICT (creditor_id) WHERE invoice_id IS NULL DO UPDATE SET covers_until = greatest(commission_drafts.covers_until, EXCLUDED.covers_until)
    RETURNING id, creditor_id
  ), written AS (
    INSERT INTO public.commission_lines (draft_id, case_id, creditor_id, payment_id, kind, paid_on, amount_cents, rate_bp, commission_cents)
    SELECT o.id, d.case_id, d.creditor_id, d.payment_id, d.kind, d.paid_on, d.amount, d.rate, d.commission
    FROM due d JOIN opened o ON o.creditor_id = d.creditor_id
    RETURNING 1
  )
  SELECT count(*) INTO added FROM written;
  RETURN added;
END
$$;

-- An amount as the firm writes it: « 1 200.00 € », or with a comma when the firm chose it (Paramètres › Cabinet).
CREATE FUNCTION app.cents_text(cents bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN cents < 0 THEN '-' ELSE '' END
    || regexp_replace((abs(cents) / 100)::text, '(\d)(?=(\d{3})+$)', '\1' || U&'\202F', 'g')
    || CASE WHEN app.cents_separator() = 'comma' THEN ',' ELSE '.' END || lpad((abs(cents) % 100)::text, 2, '0') || U&'\00A0€'
$$;

-- A line as the invoice prints it: the rate, the reference of the case, the day and the amount of the payment; never the
-- name of the debtor (an invoice is kept ten years, the name of a debtor goes with its case).
CREATE FUNCTION app.commission_label(kind text, rate integer, reference text, paid date, amount bigint) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE WHEN kind = 'CLAWBACK' THEN 'Reprise de commission, chèque impayé · ' ELSE 'Commission ' || replace(to_char(rate / 100.0, 'FM990.00'), '.', ',')
    || ' % · ' END || reference || ' · paiement du ' || to_char(paid, 'DD/MM/YYYY') || ' de ' || app.cents_text(amount)
$$;

-- The lines of a draft as they would be invoiced today: a payment no longer final (a cheque bounced before the invoice)
-- is left out.
CREATE FUNCTION app.commission_draft_lines(draft uuid) RETURNS TABLE (id uuid, kind text, case_id uuid, reference text, debtor text, paid_on date,
  amount_cents bigint, rate_bp integer, commission_cents bigint, live boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT l.id, l.kind, l.case_id, c.reference, CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END, l.paid_on,
    l.amount_cents, l.rate_bp, l.commission_cents,
    l.kind = 'CLAWBACK' OR EXISTS (SELECT 1 FROM public.payments p WHERE p.id = l.payment_id AND p.status IN ('CASHED', 'RECONCILED') AND p.settled_at IS NOT NULL)
  FROM public.commission_lines l JOIN public.cases c ON c.id = l.case_id JOIN public.debtors x ON x.id = c.debtor_id
  WHERE l.draft_id = draft
  ORDER BY l.paid_on, c.reference, l.kind
$$;

-- Comptabilité › Commission: the switch-over, the open drafts with their lines, the last commissions invoiced.
CREATE FUNCTION app.commission_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'switchOn', app.commission_switch(),
    'drafts', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', d.id, 'creditorId', d.creditor_id, 'creditor', k.name, 'coversUntil', d.covers_until, 'preparedAt', d.prepared_at,
          'lines', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'kind', l.kind, 'caseId', l.case_id, 'reference', l.reference, 'debtor', l.debtor,
              'paidOn', l.paid_on, 'amount', l.amount_cents, 'rateBp', l.rate_bp, 'commission', l.commission_cents, 'live', l.live)), '[]')
            FROM (SELECT * FROM app.commission_draft_lines(d.id) LIMIT 2000) l))
        ORDER BY k.name, d.id)
      FROM public.commission_drafts d JOIN public.creditors k ON k.id = d.creditor_id WHERE d.invoice_id IS NULL), '[]'),
    'issued', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', b.id, 'number', b.number, 'creditor', k.name, 'issuedOn', b.issued_on, 'gross', b.gross_cents,
          'lines', (SELECT count(*) FROM public.commission_lines l WHERE l.draft_id = d.id)) ORDER BY d.issued_at DESC)
      FROM (SELECT * FROM public.commission_drafts x WHERE x.invoice_id IS NOT NULL ORDER BY x.issued_at DESC LIMIT 100) d
        JOIN public.billing_documents b ON b.id = d.invoice_id JOIN public.creditors k ON k.id = d.creditor_id), '[]')
  );
END
$$;

-- « Émettre la facture »: the lines of the draft still final, as confirmed (`expected_gross` with tax and `expected_lines`,
-- 409 otherwise), invoiced in the series of the invoices (FA-), due in 30 days, the firm and the client kept, the template
-- of commission in service kept. The VAT, 20 %, as for an invoice typed by hand: rounded on the total, spread on the lines.
CREATE FUNCTION app.issue_commission(draft uuid, expected_gross bigint, expected_lines integer, firm jsonb)
RETURNS TABLE (invoice uuid, invoice_number text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  target record;
  made uuid := app.uuid_v7();
  numbered record;
  total bigint;
  count_lines integer;
  vat_total bigint;
  vat_given bigint := 0;
  done_lines integer := 0;
  line record;
  line_vat bigint;
  billed uuid;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF jsonb_typeof(firm) IS DISTINCT FROM 'object' OR expected_gross IS NULL OR expected_lines IS NULL THEN
    PERFORM app.refuse('22023');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('remittances', 0));
  SELECT d.id, d.creditor_id, d.invoice_id INTO target FROM public.commission_drafts d WHERE d.id = draft FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF target.invoice_id IS NOT NULL THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- A cheque bounced before the invoice: its line goes, the payment owes nothing.
  DELETE FROM public.commission_lines l USING app.commission_draft_lines(draft) w WHERE l.id = w.id AND NOT w.live;
  SELECT coalesce(sum(l.commission_cents), 0), count(*) INTO total, count_lines FROM public.commission_lines l WHERE l.draft_id = draft;
  vat_total := round(total * 0.2)::bigint;
  IF count_lines = 0 OR count_lines <> expected_lines OR total + vat_total <> expected_gross THEN
    PERFORM app.refuse('LG409');
  END IF;
  IF total <= 0 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT * INTO numbered FROM app.next_number('INVOICE');
  invoice := made;
  invoice_number := 'FA-' || numbered.for_year || '-' || lpad(numbered.number::text, 4, '0');
  INSERT INTO public.billing_documents (id, kind, number, creditor_id, issued_on, due_on, net_cents, vat_cents, gross_cents, snapshot, created_by, on_behalf_of_id,
    template_version_id)
  VALUES (made, 'INVOICE', invoice_number, target.creditor_id, today, today + 30, total, vat_total, total + vat_total,
    jsonb_build_object('firm', firm, 'client', (SELECT jsonb_build_object('name', c.name, 'legalName', coalesce(nullif(c.legal_name, ''), c.name),
      'address', c.address, 'postalCode', c.postal_code, 'city', c.city, 'siren', c.siren, 'vatNumber', c.vat_number) FROM public.creditors c WHERE c.id = target.creditor_id)),
    app.user_id(), app.on_behalf_of(), app.template_in_service('fac-com'));
  FOR line IN
    SELECT l.id, l.commission_cents, app.commission_label(l.kind, l.rate_bp, c.reference, l.paid_on, l.amount_cents) AS label
    FROM public.commission_lines l JOIN public.cases c ON c.id = l.case_id WHERE l.draft_id = draft ORDER BY l.paid_on, c.reference, l.kind, l.id
  LOOP
    done_lines := done_lines + 1;
    line_vat := CASE WHEN done_lines = count_lines THEN vat_total - vat_given ELSE round(line.commission_cents * 0.2)::bigint END;
    vat_given := vat_given + line_vat;
    INSERT INTO public.billing_lines (document_id, label, net_cents, vat_cents, gross_cents)
    VALUES (made, line.label, line.commission_cents, line_vat, line.commission_cents + line_vat) RETURNING id INTO billed;
    UPDATE public.commission_lines l SET billing_line_id = billed WHERE l.id = line.id;
  END LOOP;
  UPDATE public.commission_drafts d SET invoice_id = made, issued_at = now(), issued_by = app.user_id(), on_behalf_of_id = app.on_behalf_of() WHERE d.id = draft;
  PERFORM app.log('COMMISSION_INVOICE_ISSUED', 'billing_document', made, jsonb_build_object('count', least(count_lines, 9999)));
  RETURN NEXT;
END
$$;

-- ---------------------------------------------------------------- Reconciliation, the same for a click and for the bank
-- What « Rapprocher » does to a transfer « À rapprocher » once the right to act is checked: final, its receipt, the history
-- and the audit. Granted to nobody: `app.change_payment` (a colleague) and `app.bank_apply_auto` (the bank) call it.
CREATE FUNCTION app.reconcile_transfer(target uuid, paid uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.payments p SET status = 'RECONCILED', settled_at = now(), version = p.version + 1
  WHERE p.id = paid AND p.case_id = target AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.issue_receipt(paid);
  PERFORM app.add_case_event(target, 'PAYMENT_SETTLED', 'Paiement définitif, quittance générée', NULL, 'success', true);
  PERFORM app.log('PAYMENT_SETTLED', 'case', target, '{}');
END
$$;

-- As in 20261206120000_remittance_clawbacks, the reconciliation of a transfer through `app.reconcile_transfer`.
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

-- ---------------------------------------------------------------- The bank, read
-- Comptabilité › Banque: the connection, and the last 500 lines. A line without a case is seen by whoever has the page; one
-- with a case, by whoever reads the case.
CREATE FUNCTION app.bank_overview() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'connection', (SELECT jsonb_build_object('id', b.id, 'provider', b.provider, 'institution', b.institution, 'status', b.status, 'link', b.link,
        'consentUntil', b.consent_until, 'lastSyncedAt', b.last_synced_at, 'failure', b.failure, 'createdAt', b.created_at)
      FROM public.bank_connections b ORDER BY b.created_at DESC LIMIT 1),
    'imports', (SELECT count(*) FROM public.bank_imports),
    'transactions', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', t.id, 'bookedOn', t.booked_on, 'amount', t.amount_cents, 'counterparty', t.counterparty, 'text', t.remittance_text,
          'source', CASE WHEN t.connection_id IS NULL THEN 'FILE' ELSE 'FEED' END, 'status', t.status, 'version', t.version, 'failure', t.failure,
          'matchKind', t.match_kind, 'matchMode', t.match_mode, 'applyAfter', t.apply_after, 'decidedAt', t.decided_at,
          'decidedBy', (SELECT u.first_name || ' ' || u.last_name FROM public.users u WHERE u.id = t.decided_by),
          'caseId', t.case_id, 'reference', c.reference, 'debtor', CASE WHEN c.anonymized_at IS NOT NULL THEN NULL ELSE coalesce(c.deposited_name, x.name) END,
          'canAct', c.id IS NOT NULL AND app.can_act_on_case(c.officer_id))
        ORDER BY t.booked_on DESC, t.id DESC)
      FROM (SELECT * FROM public.bank_transactions y ORDER BY y.booked_on DESC, y.id DESC LIMIT 500) t
        LEFT JOIN public.cases c ON c.id = t.case_id LEFT JOIN public.debtors x ON x.id = c.debtor_id
      WHERE t.case_id IS NULL OR app.can_read_case(c.officer_id)), '[]')
  );
END
$$;

-- The cases a credit may belong to, among those the caller reads and that are still open: named by a reference in its text,
-- awaited for its amount (a transfer « À rapprocher » or an installment of a plan in force), with the name of its debtor
-- close to that of the other party, or paid before from the same IBAN. `app.bank_overview` shows them; the API scores them.
CREATE FUNCTION app.bank_candidates(targets uuid[]) RETURNS TABLE (transaction_id uuid, case_id uuid, reference text, debtor text, creditor text,
  by_reference boolean, by_transfer boolean, by_installment boolean, name_similarity real, by_iban boolean, can_act boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY
  WITH credits AS (
    SELECT t.id, t.amount_cents, t.counterparty, t.counterparty_digest,
      ARRAY(SELECT DISTINCT upper(m[1]) FROM regexp_matches(t.remittance_text, '(LGR-\d{4}-\d{5})', 'gi') AS m) AS refs
    FROM public.bank_transactions t WHERE t.id = ANY (targets[1:200]) AND t.status = 'TO_MATCH' AND t.amount_cents > 0
  ), open_cases AS (
    SELECT c.id, c.reference, c.officer_id, c.creditor_id, coalesce(c.deposited_name, x.name) AS name
    FROM public.cases c JOIN public.debtors x ON x.id = c.debtor_id
    WHERE c.anonymized_at IS NULL AND c.status <> 'LOST' AND app.can_read_case(c.officer_id)
  ), found AS (
    SELECT k.id AS tx, o.id AS case_id FROM credits k JOIN open_cases o ON o.reference = ANY (k.refs)
    UNION
    SELECT k.id, p.case_id FROM credits k JOIN public.payments p ON p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE' AND p.amount_cents = k.amount_cents
    UNION
    SELECT k.id, i.case_id FROM credits k JOIN public.installments i ON i.amount_cents = k.amount_cents
      JOIN public.payment_plans pp ON pp.id = i.plan_id AND pp.status = 'ACTIVE'
    UNION
    SELECT k.id, o.id FROM credits k JOIN open_cases o ON length(k.counterparty) >= 3 AND similarity(lower(unaccent(o.name)), lower(unaccent(k.counterparty))) >= 0.45
    UNION
    SELECT k.id, b.case_id FROM credits k JOIN public.bank_transactions b ON b.counterparty_digest = k.counterparty_digest AND b.status = 'MATCHED'
    WHERE k.counterparty_digest IS NOT NULL
  )
  SELECT k.id, o.id, o.reference, o.name, cr.name,
    o.reference = ANY (k.refs),
    EXISTS (SELECT 1 FROM public.payments p WHERE p.case_id = o.id AND p.method = 'TRANSFER' AND p.status = 'TO_RECONCILE' AND p.amount_cents = k.amount_cents
      AND NOT EXISTS (SELECT 1 FROM public.bank_transactions r WHERE r.payment_id = p.id)),
    EXISTS (SELECT 1 FROM public.installments i JOIN public.payment_plans pp ON pp.id = i.plan_id AND pp.status = 'ACTIVE'
      WHERE i.case_id = o.id AND i.amount_cents = k.amount_cents),
    similarity(lower(unaccent(o.name)), lower(unaccent(k.counterparty))),
    k.counterparty_digest IS NOT NULL AND EXISTS (SELECT 1 FROM public.bank_transactions b WHERE b.case_id = o.id AND b.status = 'MATCHED' AND b.counterparty_digest = k.counterparty_digest),
    app.can_act_on_case(o.officer_id)
  FROM found f JOIN credits k ON k.id = f.tx JOIN open_cases o ON o.id = f.case_id JOIN public.creditors cr ON cr.id = o.creditor_id;
END
$$;

-- ---------------------------------------------------------------- The bank, decided by a colleague
-- « Associer »: a credit to a case the caller acts on, as the payments of a case are (`app.can_act_on_case`). RECONCILE:
-- its one transfer « À rapprocher » of the same amount, reserved; RECORD: a new transfer, reconciled. Applied by the worker
-- after a minute, in the name of the caller, through the same code as the case (`Ledgers`); « Annuler » until then.
CREATE FUNCTION app.bank_match(target uuid, chosen uuid, mode text, expected_amount bigint, expected_version integer) RETURNS timestamptz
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
  IF mode IS NULL OR mode NOT IN ('RECONCILE', 'RECORD') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT t.id, t.status, t.version, t.amount_cents INTO line FROM public.bank_transactions t WHERE t.id = target FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF line.status <> 'TO_MATCH' OR line.version <> expected_version OR line.amount_cents <> expected_amount OR line.amount_cents <= 0 THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT c.id, c.creditor_id, c.officer_id INTO found_case FROM public.cases c WHERE c.id = chosen AND app.can_read_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(found_case.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT app.case_writable(chosen) THEN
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
    match_mode = mode, apply_after = waiting, decided_by = app.user_id(), on_behalf_of_id = app.on_behalf_of(), decided_at = now(), failure = NULL,
    version = t.version + 1
  WHERE t.id = target;
  PERFORM app.log('BANK_CREDIT_MATCHED', 'case', chosen, '{}'::jsonb);
  RETURN waiting;
END
$$;

-- « Annuler » an association not yet applied, automatic or validated: the credit is to associate again. Whoever acts on the
-- case; 409 once applied.
CREATE FUNCTION app.bank_unmatch(target uuid, expected_version integer) RETURNS void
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
  UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
    apply_after = NULL, decided_by = NULL, on_behalf_of_id = NULL, decided_at = NULL, version = t.version + 1
  WHERE t.id = target;
  PERFORM app.log('BANK_MATCH_CANCELLED', 'case', line.case_id, '{}'::jsonb);
END
$$;

-- « Hors recouvrement » (a debit, a credit that is no payment of a debtor), and back.
CREATE FUNCTION app.bank_set_scope(target uuid, out_of_scope boolean, expected_version integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_transactions t SET status = CASE WHEN out_of_scope THEN 'OUT_OF_SCOPE' ELSE 'TO_MATCH' END, decided_by = app.user_id(),
    on_behalf_of_id = app.on_behalf_of(), decided_at = now(), version = t.version + 1
  WHERE t.id = target AND t.version = expected_version AND t.status = CASE WHEN out_of_scope THEN 'TO_MATCH' ELSE 'OUT_OF_SCOPE' END;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.bank_transactions t WHERE t.id = target) THEN
      PERFORM app.refuse('LG404');
    END IF;
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.log(CASE WHEN out_of_scope THEN 'BANK_CREDIT_OUT_OF_SCOPE' ELSE 'BANK_CREDIT_RESTORED' END, 'bank_transaction', target, '{}'::jsonb);
END
$$;

-- What the worker needs to apply an association validated by a colleague, read in the name of that colleague: null when it
-- is no longer waiting (cancelled, or applied).
CREATE FUNCTION app.bank_pending(target uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT jsonb_build_object('caseId', t.case_id, 'paymentId', t.payment_id, 'mode', t.match_mode, 'amount', t.amount_cents, 'bookedOn', t.booked_on,
      'label', left(coalesce(nullif(btrim(t.remittance_text), ''), nullif(btrim(t.counterparty), ''), 'Virement reçu'), 140), 'version', t.version,
      'paymentVersion', (SELECT p.version FROM public.payments p WHERE p.id = t.payment_id))
    FROM public.bank_transactions t WHERE t.id = target AND t.status = 'PENDING' AND t.match_kind = 'MANUAL' AND t.decided_by = app.user_id());
END
$$;

-- Applied: the payment of the case, reconciled (in the name of the colleague, in the same transaction as the payment).
CREATE FUNCTION app.bank_applied(target uuid, paid uuid, expected_version integer) RETURNS void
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
END
$$;

-- Not applied (the right to act lost, the case closed, the transfer changed): to associate again, with the reason.
CREATE FUNCTION app.bank_not_applied(target uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR reason !~ '^[A-Z_]{1,40}$' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
    apply_after = NULL, failure = reason, version = t.version + 1
  WHERE t.id = target AND t.status = 'PENDING';
END
$$;

-- ---------------------------------------------------------------- The bank, by the application
-- The sure credits, tried once each: one reference LGR- in the text naming one open case, which has one transfer « À
-- rapprocher » of the same amount, not reserved. Then waiting ten minutes, for « Annuler ». Returns how many.
CREATE FUNCTION app.bank_auto_match() RETURNS integer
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
      match_mode = 'RECONCILE', apply_after = now() + interval '10 minutes', decided_at = now(), version = t.version + 1
    WHERE t.id = line.id;
    matched := matched + 1;
  END LOOP;
  RETURN matched;
END
$$;

-- The automatic associations whose ten minutes are over, applied by the application: the same reconciliation as a click.
-- Whatever changed meanwhile (the transfer reconciled by hand, the case closed) puts the credit back to associate.
CREATE FUNCTION app.bank_apply_auto() RETURNS integer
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
      applied := applied + 1;
    ELSE
      UPDATE public.bank_transactions t SET status = 'TO_MATCH', case_id = NULL, creditor_id = NULL, payment_id = NULL, match_kind = NULL, match_mode = NULL,
        apply_after = NULL, decided_at = NULL, failure = 'CHANGED', version = t.version + 1
      WHERE t.id = line.id;
    END IF;
  END LOOP;
  RETURN applied;
END
$$;

-- Lines of the account read by the worker (provider) or imported by a colleague: once each (by their fingerprint).
-- `rows`: [{ fingerprint, bookedOn, amount, counterparty, text, key }] (key: hex of the digest of the IBAN, or null).
CREATE FUNCTION app.bank_insert(connection uuid, import uuid, rows jsonb) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  added integer;
BEGIN
  IF jsonb_typeof(rows) IS DISTINCT FROM 'array' OR jsonb_array_length(rows) > 5000 THEN
    PERFORM app.refuse('22023');
  END IF;
  INSERT INTO public.bank_transactions (connection_id, import_id, fingerprint, booked_on, amount_cents, counterparty, remittance_text, counterparty_digest)
  SELECT connection, import, r.fingerprint, r."bookedOn", r.amount, left(coalesce(r.counterparty, ''), 140), left(coalesce(r.text, ''), 500),
    CASE WHEN r.key ~ '^[0-9a-f]{64}$' THEN decode(r.key, 'hex') END
  FROM jsonb_to_recordset(rows) AS r (fingerprint text, "bookedOn" date, amount bigint, counterparty text, text text, key text)
  WHERE r.amount <> 0
  ON CONFLICT (fingerprint) DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  RETURN added;
END
$$;

-- « Importer un relevé » (CAMT.053 or OFX), when no connection reads the account: the lines new to Legarec.
CREATE FUNCTION app.bank_import(wanted text, digest bytea, rows jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  made uuid := app.uuid_v7();
  added integer;
  total integer := jsonb_array_length(rows);
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.bank_imports (id, format, sha256, transactions, duplicates, created_by, on_behalf_of_id)
  VALUES (made, wanted, digest, 0, 0, app.user_id(), app.on_behalf_of());
  added := app.bank_insert(NULL, made, rows);
  -- The counts, once known (an import is otherwise never changed).
  UPDATE public.bank_imports i SET transactions = added, duplicates = total - added WHERE i.id = made;
  PERFORM app.log('BANK_STATEMENT_IMPORTED', 'bank_import', made, jsonb_build_object('count', least(added, 9999)));
  RETURN jsonb_build_object('id', made, 'added', added, 'duplicates', total - added);
END
$$;

-- « Connecter la banque »: one connection at a time; the worker asks the provider for the link of consent.
CREATE FUNCTION app.bank_connect(wanted_provider text, wanted_institution text) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bank_connections b WHERE b.status IN ('PENDING', 'ACTIVE')) THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.bank_connections (provider, institution, created_by, on_behalf_of_id)
  VALUES (wanted_provider, wanted_institution, app.user_id(), app.on_behalf_of()) RETURNING id INTO made;
  PERFORM app.log('BANK_CONNECTION_ASKED', 'bank_connection', made, '{}'::jsonb);
  RETURN made;
END
$$;

-- « Déconnecter »: the connection in force ends here; the worker withdraws the consent at the provider.
CREATE FUNCTION app.bank_disconnect(expected uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_connections b SET status = 'REVOKED', ended_at = now(), ended_by = app.user_id()
  WHERE b.id = expected AND b.status IN ('PENDING', 'ACTIVE', 'EXPIRED', 'FAILED');
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  PERFORM app.log('BANK_CONNECTION_ENDED', 'bank_connection', expected, '{}'::jsonb);
END
$$;

-- The worker, for the provider: the connections to follow, and what the provider said of one.
CREATE FUNCTION app.bank_connections_to_follow() RETURNS TABLE (id uuid, provider text, institution text, status text, requisition_ref text, account_ref text,
  consent_until date, last_synced_at timestamptz, renewal_told_at timestamptz, created_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT b.id, b.provider, b.institution, b.status, b.requisition_ref, b.account_ref, b.consent_until, b.last_synced_at, b.renewal_told_at, b.created_at
    FROM public.bank_connections b WHERE b.status IN ('PENDING', 'ACTIVE') OR (b.status = 'REVOKED' AND b.requisition_ref IS NOT NULL);
END
$$;

-- `change`: { status?, requisitionRef?, accountRef?, link?, consentUntil?, synced?, failure?, forgotten? }.
CREATE FUNCTION app.bank_connection_update(target uuid, change jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR jsonb_typeof(change) IS DISTINCT FROM 'object' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.bank_connections b SET
    status = coalesce(change ->> 'status', b.status),
    requisition_ref = CASE WHEN change ? 'forgotten' THEN NULL ELSE coalesce(change ->> 'requisitionRef', b.requisition_ref) END,
    account_ref = coalesce(change ->> 'accountRef', b.account_ref),
    link = CASE WHEN change ? 'link' THEN change ->> 'link' ELSE b.link END,
    consent_until = coalesce((change ->> 'consentUntil')::date, b.consent_until),
    last_synced_at = CASE WHEN change ? 'synced' THEN now() ELSE b.last_synced_at END,
    failure = CASE WHEN change ? 'failure' THEN change ->> 'failure' ELSE b.failure END,
    ended_at = CASE WHEN change ->> 'status' IN ('EXPIRED', 'FAILED') THEN now() ELSE b.ended_at END
  WHERE b.id = target;
END
$$;

-- The consent ends within ten days: each Director is told, once per connection.
CREATE FUNCTION app.tell_bank_consent(target uuid) RETURNS boolean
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
  SELECT u.id, 'BANK_CONSENT_ENDING'::public.notification_kind, u.id, target FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE';
  RETURN true;
END
$$;

-- The IBAN of the dedicated account (Paramètres › Cabinet), to keep the one account of the consent that is it.
CREATE FUNCTION app.dedicated_iban() RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT upper(regexp_replace(s.value #>> '{}', '\s', '', 'g')) FROM public.settings s WHERE s.key = 'firm.cabinet.iban');
END
$$;

-- The keys of GoCardless, for the worker that reads the account.
CREATE FUNCTION app.gocardless_keys() RETURNS TABLE (name text, id uuid, value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT DISTINCT ON (s.name) s.name::text, s.id, s.value_cipher FROM public.vault_secrets s
    WHERE s.name::text IN ('GOCARDLESS_SECRET_ID', 'GOCARDLESS_SECRET_KEY') AND s.status = 'VALID' AND s.value_cipher IS NOT NULL
    ORDER BY s.name, s.created_at DESC;
END
$$;

-- Ten years after their day, as the payments: the lines of the account and of the commissions.
-- With the rights of its caller (the policies `retention_purge` above): the retention alone may run it.
CREATE FUNCTION app.purge_accounting_lines() RETURNS integer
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
  DELETE FROM public.commission_lines l WHERE l.paid_on < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years';
  GET DIAGNOSTICS more = ROW_COUNT;
  removed := removed + more;
  DELETE FROM public.commission_drafts d WHERE d.covers_until < (now() AT TIME ZONE 'Europe/Paris')::date - interval '10 years'
    AND NOT EXISTS (SELECT 1 FROM public.commission_lines l WHERE l.draft_id = d.id);
  GET DIAGNOSTICS more = ROW_COUNT;
  RETURN removed + more;
END
$$;

REVOKE ALL ON FUNCTION app.settled_day(timestamptz), app.commission_switch(), app.commission_switch_state(),
  app.set_commission_switch(date, date), app.prepare_commissions(date), app.cents_text(bigint), app.commission_label(text, integer, text, date, bigint),
  app.commission_draft_lines(uuid), app.commission_overview(), app.issue_commission(uuid, bigint, integer, jsonb), app.reconcile_transfer(uuid, uuid),
  app.bank_overview(), app.bank_candidates(uuid[]), app.bank_match(uuid, uuid, text, bigint, integer), app.bank_unmatch(uuid, integer),
  app.bank_set_scope(uuid, boolean, integer), app.bank_pending(uuid), app.bank_applied(uuid, uuid, integer), app.bank_not_applied(uuid, text),
  app.bank_auto_match(), app.bank_apply_auto(), app.bank_insert(uuid, uuid, jsonb), app.bank_import(text, bytea, jsonb), app.bank_connect(text, text),
  app.bank_disconnect(uuid), app.bank_connections_to_follow(), app.bank_connection_update(uuid, jsonb), app.tell_bank_consent(uuid), app.dedicated_iban(),
  app.gocardless_keys(), app.purge_accounting_lines() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.commission_switch_state(), app.set_commission_switch(date, date), app.commission_overview(),
  app.issue_commission(uuid, bigint, integer, jsonb), app.bank_overview(), app.bank_candidates(uuid[]), app.bank_match(uuid, uuid, text, bigint, integer),
  app.bank_unmatch(uuid, integer), app.bank_set_scope(uuid, boolean, integer), app.bank_pending(uuid), app.bank_applied(uuid, uuid, integer),
  app.bank_import(text, bytea, jsonb), app.bank_connect(text, text), app.bank_disconnect(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.prepare_commissions(date), app.bank_not_applied(uuid, text), app.bank_auto_match(), app.bank_apply_auto(),
  app.bank_insert(uuid, uuid, jsonb), app.bank_connections_to_follow(), app.bank_connection_update(uuid, jsonb), app.tell_bank_consent(uuid),
  app.dedicated_iban(), app.gocardless_keys() TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.purge_accounting_lines() TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Never both regimes for a payment: a line of a remittance that withholds a fee and a line of commission exclude each other.
-- Both are written under the lock of the remittances, by the functions of the definer (it runs with their rights).
CREATE FUNCTION app.one_commission_regime() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'remittance_lines' THEN
    IF NEW.kind = 'PAYMENT' AND NEW.fee_net_cents <> 0
      AND EXISTS (SELECT 1 FROM public.commission_lines l WHERE l.payment_id = NEW.payment_id AND l.kind = 'COMMISSION') THEN
      RAISE EXCEPTION 'payment already invoiced' USING ERRCODE = 'LG409';
    END IF;
  ELSIF NEW.kind = 'COMMISSION'
    AND EXISTS (SELECT 1 FROM public.remittance_lines r WHERE r.payment_id = NEW.payment_id AND r.kind = 'PAYMENT' AND r.fee_net_cents <> 0) THEN
    RAISE EXCEPTION 'fee already withheld' USING ERRCODE = 'LG409';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.one_commission_regime() FROM PUBLIC;
CREATE TRIGGER one_commission_regime BEFORE INSERT ON remittance_lines FOR EACH ROW EXECUTE FUNCTION app.one_commission_regime();
CREATE TRIGGER one_commission_regime BEFORE INSERT ON commission_lines FOR EACH ROW EXECUTE FUNCTION app.one_commission_regime();
