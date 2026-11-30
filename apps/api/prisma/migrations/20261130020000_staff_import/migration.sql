-- The import of a file of claims by the Director, from the Débiteurs page of the team (request of 30/11/2026): read as the
-- creditor's import is, for a creditor the Director chooses, then each debtor deposited and opened at once, since the
-- Director is the one who would accept it. The creditor's limit of 500 deposits a day does not apply; the import's do
-- (5,000 lines, 20 a hour, 10 waiting).
ALTER TABLE claim_deposits ADD COLUMN by_staff boolean NOT NULL DEFAULT false;
GRANT SELECT (by_staff) ON claim_deposits TO legarec_staff;

-- The Director's own imports, beside those of the creditors: the creditor neither reads nor confirms them.
ALTER TABLE claim_imports ADD COLUMN by_staff boolean NOT NULL DEFAULT false;
DROP POLICY partner_own ON claim_imports;
DROP POLICY partner_confirm ON claim_imports;
DROP POLICY partner_add ON claim_imports;
CREATE POLICY partner_add ON claim_imports FOR INSERT TO legarec_partner
  WITH CHECK (creditor_id = (SELECT app.partner_creditor()) AND NOT by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'PENDING' AND confirmed_at IS NULL);
CREATE POLICY partner_own ON claim_imports FOR SELECT TO legarec_partner USING (creditor_id = (SELECT app.partner_creditor()) AND NOT by_staff);
CREATE POLICY partner_confirm ON claim_imports FOR UPDATE TO legarec_partner
  USING (creditor_id = (SELECT app.partner_creditor()) AND NOT by_staff AND status = 'PENDING' AND expires_at > now())
  WITH CHECK (creditor_id = (SELECT app.partner_creditor()) AND NOT by_staff AND status = 'CONFIRMED');
GRANT SELECT (by_staff), INSERT (by_staff) ON claim_imports TO legarec_partner;
CREATE POLICY staff_add ON claim_imports FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR' AND by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'PENDING' AND confirmed_at IS NULL);
CREATE POLICY staff_confirm ON claim_imports FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'PENDING' AND expires_at > now())
  WITH CHECK ((SELECT app.staff_role()) = 'DIRECTOR' AND by_staff AND uploaded_by = (SELECT app.user_id()) AND status = 'CONFIRMED');
GRANT SELECT (claims, errors, expires_at, by_staff), INSERT (id, creditor_id, uploaded_by, by_staff, status, lines, valid, total_cents, claims, errors),
  UPDATE (status, created_count, confirmed_at, claims, errors) ON claim_imports TO legarec_staff;

GRANT SELECT (status) ON creditors TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.staff_deposit(holder uuid, wanted_name text, siret text, address text, email text, phone text, invoices jsonb,
  other_emails text[], other_phones text[], OUT outcome text, OUT opened uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
  wanted_siren text := CASE WHEN coalesce(siret, '') <> '' THEN left(siret, 9) END;
  total bigint;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() IS DISTINCT FROM 'DIRECTOR' OR jsonb_typeof(invoices) <> 'array'
    OR jsonb_array_length(invoices) NOT BETWEEN 1 AND 50 THEN
    PERFORM app.refuse('42501');
  END IF;
  IF cardinality(coalesce(other_emails, '{}')) > 19 OR cardinality(coalesce(other_phones, '{}')) > 19
    OR EXISTS (SELECT 1 FROM unnest(coalesce(other_emails, '{}')) AS v WHERE length(btrim(v)) NOT BETWEEN 3 AND 254 OR position('@' IN v) = 0)
    OR EXISTS (SELECT 1 FROM unnest(coalesce(other_phones, '{}')) AS v WHERE length(btrim(v)) NOT BETWEEN 1 AND 30) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(invoices) AS line
      WHERE (line ->> 'issuedOn')::date IS NULL OR (line ->> 'dueOn')::date IS NULL OR (line ->> 'amount')::bigint NOT BETWEEN 1 AND 2147483647
        OR length(btrim(coalesce(line ->> 'number', ''))) NOT BETWEEN 1 AND 60) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.creditors c WHERE c.id = holder AND c.status = 'ACTIVE') THEN
    outcome := 'NO_CREDITOR';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.mandates m WHERE m.creditor_id = holder AND m.starts_on <= today AND (m.ends_on IS NULL OR m.ends_on >= today)) THEN
    outcome := 'NO_MANDATE';
    RETURN;
  END IF;
  -- Checked under the lock the opening takes, so that it opens what was checked.
  IF wanted_siren IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('debtor:' || wanted_siren, 0));
    IF EXISTS (SELECT 1 FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
        WHERE c.creditor_id = holder AND d.siren = wanted_siren AND c.closed_on IS NULL) THEN
      outcome := 'CASE_EXISTS';
      RETURN;
    END IF;
  END IF;
  SELECT sum((line ->> 'amount')::bigint) INTO total FROM jsonb_array_elements(invoices) AS line;
  made := app.uuid_v7();
  INSERT INTO public.claim_deposits (id, creditor_id, deposited_by, by_staff, debtor_name, siret, address, email, phone, other_emails, other_phones, invoices,
    files, total_cents, invoice_count)
  VALUES (made, holder, app.user_id(), true, btrim(wanted_name), nullif(siret, ''), btrim(address), nullif(btrim(coalesce(email, '')), ''),
    nullif(btrim(coalesce(phone, '')), ''),
    ARRAY(SELECT btrim(v) FROM unnest(coalesce(other_emails, '{}')) WITH ORDINALITY AS t (v, n) ORDER BY n),
    ARRAY(SELECT btrim(v) FROM unnest(coalesce(other_phones, '{}')) WITH ORDINALITY AS t (v, n) ORDER BY n),
    invoices, '{}', total, jsonb_array_length(invoices));
  SELECT a.outcome, a.opened INTO outcome, opened FROM app.accept_deposit(made, total) AS a;
  -- Checked above: anything else would leave a deposit waiting that nobody asked for.
  IF outcome IS DISTINCT FROM 'OPENED' THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION app.accept_deposit(target uuid, expected bigint, OUT outcome text, OUT opened uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  deposit public.claim_deposits%ROWTYPE;
  mandate record;
  wanted_siren text;
  debtor uuid;
  this_year integer := extract(year FROM now() AT TIME ZONE 'Europe/Paris');
  drawn integer;
  taken integer;
  today date := (now() AT TIME ZONE 'Europe/Paris')::date;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() IS NULL OR app.staff_role() NOT IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT * INTO deposit FROM public.claim_deposits k WHERE k.id = target FOR UPDATE;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF deposit.status <> 'PENDING' OR deposit.total_cents IS DISTINCT FROM expected THEN
    outcome := 'CHANGED';
    RETURN;
  END IF;
  SELECT m.id, m.scenario INTO mandate FROM public.mandates m
  WHERE m.creditor_id = deposit.creditor_id AND m.starts_on <= today AND (m.ends_on IS NULL OR m.ends_on >= today) ORDER BY m.starts_on DESC LIMIT 1;
  IF NOT FOUND THEN
    outcome := 'NO_MANDATE';
    RETURN;
  END IF;
  wanted_siren := left(deposit.siret, 9);
  IF wanted_siren IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('debtor:' || wanted_siren, 0));
    SELECT d.id INTO debtor FROM public.debtors d WHERE d.siren = wanted_siren;
  END IF;
  IF debtor IS NOT NULL AND EXISTS (SELECT 1 FROM public.cases c WHERE c.creditor_id = deposit.creditor_id AND c.debtor_id = debtor AND c.closed_on IS NULL) THEN
    outcome := 'CASE_EXISTS';
    RETURN;
  END IF;
  IF debtor IS NULL THEN
    debtor := app.uuid_v7();
    INSERT INTO public.debtors (id, kind, name, siren, name_confirmed)
    VALUES (debtor, CASE WHEN wanted_siren IS NULL THEN 'INDIVIDUAL' ELSE 'COMPANY' END::debtor_kind, deposit.debtor_name, wanted_siren, false);
  END IF;
  INSERT INTO public.number_sequences AS s (kind, year, last_value) VALUES ('CASE', this_year, 1)
  ON CONFLICT (kind, year) DO UPDATE SET last_value = s.last_value + 1 RETURNING last_value INTO drawn;
  -- The case takes the id of its deposit: the policies above let nothing else be written.
  opened := deposit.id;
  INSERT INTO public.cases (id, reference, creditor_id, debtor_id, status, mandate_id, debtor_siret, debtor_address, scenario, deposited_name)
  VALUES (opened, format('LGR-%s-%s', this_year, lpad(drawn::text, 5, '0')), deposit.creditor_id, debtor, 'NEW', mandate.id, deposit.siret, deposit.address,
    mandate.scenario, deposit.debtor_name);
  INSERT INTO public.case_invoices (case_id, creditor_id, number, issued_on, due_on, claimed_cents, principal_cents)
  SELECT opened, deposit.creditor_id, btrim(line ->> 'number'), (line ->> 'issuedOn')::date, (line ->> 'dueOn')::date, (line ->> 'amount')::integer, (line ->> 'amount')::integer
  FROM jsonb_array_elements(deposit.invoices) AS line;
  -- What the creditor gives is neither verified nor used to send the access code (question 112).
  IF deposit.email IS NOT NULL THEN
    INSERT INTO public.case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, is_primary, source)
    VALUES (opened, deposit.creditor_id, 'EMAIL', 'Fournie par le créancier', deposit.email, lower(deposit.email), 'UNVERIFIED', true, 'CREDITOR');
  END IF;
  IF length(regexp_replace(coalesce(deposit.phone, ''), '\D', '', 'g')) >= 3 THEN
    INSERT INTO public.case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, is_primary, source)
    VALUES (opened, deposit.creditor_id, 'PHONE', 'Fourni par le créancier', deposit.phone,
      regexp_replace(regexp_replace(deposit.phone, '\D', '', 'g'), '^33(?=[1-9])', '0'), 'UNVERIFIED', true, 'CREDITOR');
  END IF;
  -- The other addresses and numbers given by an import: after the first, once each, neither verified nor first.
  INSERT INTO public.case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, is_primary, source)
  SELECT opened, deposit.creditor_id, 'EMAIL', 'Fournie par le créancier', v, lower(v), 'UNVERIFIED', false, 'CREDITOR'
  FROM (SELECT DISTINCT ON (lower(v)) v, n FROM unnest(deposit.other_emails) WITH ORDINALITY AS t (v, n) ORDER BY lower(v), n) AS e
  WHERE lower(v) IS DISTINCT FROM lower(deposit.email)
  ORDER BY n;
  INSERT INTO public.case_contacts (case_id, creditor_id, kind, label, value, value_normalized, status, is_primary, source)
  SELECT opened, deposit.creditor_id, 'PHONE', 'Fourni par le créancier', v, normalized, 'UNVERIFIED', false, 'CREDITOR'
  FROM (SELECT DISTINCT ON (normalized) v, n, normalized FROM (
      SELECT v, n, regexp_replace(regexp_replace(v, '\D', '', 'g'), '^33(?=[1-9])', '0') AS normalized FROM unnest(deposit.other_phones) WITH ORDINALITY AS t (v, n)) AS p
    WHERE length(normalized) >= 3 ORDER BY normalized, n) AS q
  WHERE normalized IS DISTINCT FROM regexp_replace(regexp_replace(coalesce(deposit.phone, ''), '\D', '', 'g'), '^33(?=[1-9])', '0')
  ORDER BY n;
  UPDATE public.documents d SET case_id = opened, creditor_id = deposit.creditor_id
  WHERE d.id = ANY (deposit.files) AND d.case_id IS NULL AND d.uploaded_by_creditor = deposit.creditor_id;
  GET DIAGNOSTICS taken = ROW_COUNT;
  IF taken <> cardinality(deposit.files) THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- Imported by the Director: no deposit of the creditor to tell.
  IF NOT deposit.by_staff THEN
    INSERT INTO public.case_events (case_id, creditor_id, kind, title, tone, actor_kind, actor_id, actor_label, visible_to_creditor, occurred_at)
    VALUES (opened, deposit.creditor_id, 'CASE_DEPOSITED', 'Créance déposée par le créancier', 'info', 'CREDITOR', deposit.deposited_by, 'créancier', true,
      deposit.created_at);
  END IF;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, tone, actor_kind, actor_id, actor_label, on_behalf_of_id, visible_to_creditor)
  VALUES (opened, deposit.creditor_id, 'DEPOSIT_ACCEPTED', 'Dossier ouvert par le cabinet', 'success', app.actor_kind(), app.actor_id(), app.actor_label(),
    app.on_behalf_of(), true);
  -- For the team only: the name to check against the register, and whether it is that of the debtor already known.
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_label, visible_to_creditor)
  SELECT opened, deposit.creditor_id, 'DEPOSITED_NAME', 'Raison sociale donnée par le créancier, à vérifier',
    CASE WHEN d.name_confirmed AND app.plain_name(d.name) <> app.plain_name(deposit.debtor_name) THEN 'Différente de celle déjà connue pour ce SIREN : ' ELSE '' END
      || deposit.debtor_name,
    'warning', 'SYSTEM', 'automatique', false
  FROM public.debtors d WHERE d.id = debtor;
  UPDATE public.claim_deposits k SET status = 'ACCEPTED', opened_case = opened, decided_by = app.user_id(), on_behalf_of_id = app.on_behalf_of(), decided_at = now(),
    debtor_name = NULL, siret = NULL, address = NULL, email = NULL, phone = NULL, other_emails = '{}', other_phones = '{}', invoices = NULL,
    files = '{}'
  WHERE k.id = target;
  PERFORM app.log('DEPOSIT_ACCEPTED', 'case', opened, '{}'::jsonb);
  outcome := 'OPENED';
END
$$;

GRANT EXECUTE ON FUNCTION app.staff_deposit(uuid, text, text, text, text, text, jsonb, text[], text[]) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
