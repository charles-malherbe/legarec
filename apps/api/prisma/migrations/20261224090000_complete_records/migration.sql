-- The records already kept, improved (request of the user, 23/12/2026: « Améliorer la base de données déjà rempli »).
-- Only what is blank is filled and only what is written twice is taken off: nothing a person typed is ever replaced.
--
-- 1. Once, below: the SIREN of a debtor that only its cases knew, and the addresses kept whole in the street.
-- 2. Then by the worker, every five minutes: the SIRET and the address of a company debtor or of a creditor that has none,
--    from what the register of companies says of its SIREN (`company_records`).

-- ---------------------------------------------------------------- 1. Once
-- A company whose cases carry one same SIREN, held by no other debtor: two debtors are never put together here.
ALTER TABLE cases NO FORCE ROW LEVEL SECURITY;
ALTER TABLE debtors NO FORCE ROW LEVEL SECURITY;
ALTER TABLE creditors NO FORCE ROW LEVEL SECURITY;
UPDATE debtors d SET siren = f.siren
FROM (
  SELECT k.debtor_id, min(left(k.debtor_siret, 9)) AS siren FROM cases k JOIN debtors o ON o.id = k.debtor_id
  WHERE o.siren IS NULL AND o.kind <> 'INDIVIDUAL' AND o.anonymized_at IS NULL AND k.debtor_siret ~ '^[0-9]{14}$'
  GROUP BY k.debtor_id HAVING count(DISTINCT left(k.debtor_siret, 9)) = 1
) f
WHERE d.id = f.debtor_id
  AND NOT EXISTS (SELECT 1 FROM debtors other WHERE other.siren = f.siren)
  AND NOT EXISTS (
    SELECT 1 FROM cases k JOIN debtors o ON o.id = k.debtor_id
    WHERE o.siren IS NULL AND o.id <> f.debtor_id AND k.debtor_siret ~ '^[0-9]{14}$' AND left(k.debtor_siret, 9) = f.siren);

-- « 12 rue Haute, 69003 Lyon » in the street while the postal code or the city is blank, or written again in its own
-- field. Another postal code or another city than the one typed: left as it is. The address itself does not change, hence
-- the trigger off: an address « à vérifier » stays so.
ALTER TABLE cases DISABLE TRIGGER cases_address_changed;
UPDATE cases c SET debtor_address = p.street, debtor_postal_code = p.postal_code, debtor_city = coalesce(nullif(btrim(c.debtor_city), ''), p.city)
FROM (SELECT k.id, a.* FROM cases k, app.address_parts(k.debtor_address) a WHERE k.debtor_address IS NOT NULL AND k.anonymized_at IS NULL) p
WHERE p.id = c.id AND p.postal_code IS NOT NULL AND length(p.city) <= 120 AND coalesce(nullif(btrim(c.debtor_postal_code), ''), p.postal_code) = p.postal_code
  AND (coalesce(btrim(c.debtor_city), '') = ''
    OR regexp_replace(lower(unaccent(c.debtor_city)), '[^a-z0-9]', '', 'g') = regexp_replace(lower(unaccent(p.city)), '[^a-z0-9]', '', 'g'));
ALTER TABLE cases ENABLE TRIGGER cases_address_changed;

UPDATE creditors c SET address = p.street, postal_code = p.postal_code, city = coalesce(nullif(btrim(c.city), ''), p.city)
FROM (SELECT k.id, a.* FROM creditors k, app.address_parts(k.address) a WHERE k.address IS NOT NULL) p
WHERE p.id = c.id AND p.postal_code IS NOT NULL AND length(p.city) <= 120 AND coalesce(nullif(btrim(c.postal_code), ''), p.postal_code) = p.postal_code
  AND (coalesce(btrim(c.city), '') = ''
    OR regexp_replace(lower(unaccent(c.city)), '[^a-z0-9]', '', 'g') = regexp_replace(lower(unaccent(p.city)), '[^a-z0-9]', '', 'g'));
ALTER TABLE creditors FORCE ROW LEVEL SECURITY;
ALTER TABLE debtors FORCE ROW LEVEL SECURITY;
ALTER TABLE cases FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- 2. From the register, every five minutes
GRANT SELECT (siren, found, active, name, siret, street, postal_code, city) ON company_records TO legarec_definer;
CREATE POLICY definer_read ON company_records FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (siret, address, postal_code, city, legal_name, status, version), UPDATE (siret, address, postal_code, city, version, updated_at) ON creditors
  TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The same company: a wrong SIREN must never send a letter to somebody else. « Batiplus » and « BATIPLUS FRANCE SAS » are.
CREATE FUNCTION app.same_company(typed text, official text) RETURNS boolean
LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.plain_name(typed) = app.plain_name(official)
    OR (length(app.plain_name(typed)) >= 4 AND strpos(app.plain_name(official), app.plain_name(typed)) > 0)
    OR (length(app.plain_name(official)) >= 4 AND strpos(app.plain_name(typed), app.plain_name(official)) > 0), false)
$$;

-- The head office of an active company, under the same name, for an open case or an active creditor. An address goes in
-- whole or not at all, never beside the SIRET of another establishment; a SIRET, only with that address or one of the same
-- postal code. Once for a case: what a colleague empties afterwards stays empty. The number of records completed.
CREATE FUNCTION app.complete_from_register() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  completed integer;
  one record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  WITH blank AS (
    SELECT c.id, r.siret, r.street, r.postal_code, r.city,
      coalesce(btrim(c.debtor_siret), '') = '' AS no_siret,
      coalesce(btrim(c.debtor_address), '') = '' AND coalesce(btrim(c.debtor_postal_code), '') = '' AND coalesce(btrim(c.debtor_city), '') = ''
        AND coalesce(nullif(btrim(c.debtor_siret), ''), r.siret) = r.siret AS no_address,
      c.debtor_postal_code = r.postal_code AS same_place
    FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id JOIN public.company_records r ON r.siren = d.siren
    WHERE d.kind = 'COMPANY' AND d.anonymized_at IS NULL AND c.anonymized_at IS NULL AND c.closed_on IS NULL
      AND r.found AND r.active AND r.siret IS NOT NULL AND r.street IS NOT NULL AND r.postal_code IS NOT NULL AND length(r.city) <= 120
      AND (coalesce(btrim(c.debtor_siret), '') = '' OR coalesce(btrim(c.debtor_address), '') = '')
      AND app.same_company(d.name, r.name)
      AND NOT EXISTS (SELECT 1 FROM public.case_events e WHERE e.case_id = c.id AND e.kind = 'DEBTOR_DETAILS_COMPLETED')
  ), filled AS (
    UPDATE public.cases c SET
      debtor_siret = CASE WHEN b.no_siret THEN b.siret ELSE c.debtor_siret END,
      debtor_address = CASE WHEN b.no_address THEN b.street ELSE c.debtor_address END,
      debtor_postal_code = CASE WHEN b.no_address THEN b.postal_code ELSE c.debtor_postal_code END,
      debtor_city = CASE WHEN b.no_address THEN b.city ELSE c.debtor_city END
    FROM blank b WHERE c.id = b.id AND (b.no_address OR (b.no_siret AND b.same_place))
    RETURNING c.id, c.creditor_id, b.no_siret, b.no_address
  )
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label)
  SELECT f.id, f.creditor_id, 'DEBTOR_DETAILS_COMPLETED', 'Fiche complétée depuis le registre des entreprises',
    CASE WHEN f.no_siret AND f.no_address THEN 'SIRET et adresse du siège' WHEN f.no_address THEN 'Adresse du siège' ELSE 'SIRET du siège' END,
    'info', app.actor_kind(), app.actor_id(), app.actor_label()
  FROM filled f;
  GET DIAGNOSTICS completed = ROW_COUNT;

  FOR one IN
    WITH blank AS (
      SELECT k.id, r.siret, r.street, r.postal_code, r.city,
        coalesce(btrim(k.siret), '') = '' AS no_siret,
        coalesce(btrim(k.address), '') = '' AND coalesce(btrim(k.postal_code), '') = '' AND coalesce(btrim(k.city), '') = ''
          AND coalesce(nullif(btrim(k.siret), ''), r.siret) = r.siret AS no_address,
        k.postal_code = r.postal_code AS same_place
      FROM public.creditors k JOIN public.company_records r ON r.siren = k.siren
      WHERE k.status = 'ACTIVE' AND r.found AND r.active AND r.siret IS NOT NULL AND r.street IS NOT NULL AND r.postal_code IS NOT NULL
        AND length(r.city) <= 120
        AND (coalesce(btrim(k.siret), '') = '' OR coalesce(btrim(k.address), '') = '')
        AND (app.same_company(k.name, r.name) OR app.same_company(k.legal_name, r.name))
    )
    UPDATE public.creditors k SET
      siret = CASE WHEN b.no_siret THEN b.siret ELSE k.siret END,
      address = CASE WHEN b.no_address THEN b.street ELSE k.address END,
      postal_code = CASE WHEN b.no_address THEN b.postal_code ELSE k.postal_code END,
      city = CASE WHEN b.no_address THEN b.city ELSE k.city END,
      version = k.version + 1, updated_at = now()
    FROM blank b WHERE k.id = b.id AND (b.no_address OR (b.no_siret AND b.same_place))
    RETURNING k.id
  LOOP
    PERFORM app.log('CREDITOR_COMPLETED', 'creditor', one.id, '{}'::jsonb);
    completed := completed + 1;
  END LOOP;
  RETURN completed;
END
$$;
REVOKE ALL ON FUNCTION app.same_company(text, text), app.complete_from_register() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.complete_from_register() TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
