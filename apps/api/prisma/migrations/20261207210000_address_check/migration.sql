-- A letter came back for want of a right address (lot 7, 07/12/2026): the address of the case is « à vérifier », and no
-- letter leaves for it until a colleague confirms it (« Confirmer l'adresse ») or changes it (« Modifier le débiteur »).
-- E-mails and texts are not concerned. Written by the worker, from what MySendingBox and La Poste say of a letter posted
-- for real: an address said wrong, or a letter returned without any notice of the postman. A registered letter returned
-- after a notice was not collected: its address is right.

ALTER TABLE cases
  -- Since when the address is to check: the day the letter came back.
  ADD COLUMN address_check_since timestamptz(3),
  -- The letter that came back, which « Confirmer l'adresse » names: a check that changed meanwhile is not confirmed blind.
  ADD COLUMN address_check_sending uuid,
  -- The last time a person typed the address or confirmed it: a letter asked before it says nothing of the address of now.
  ADD COLUMN address_checked_at timestamptz(3),
  ADD CONSTRAINT cases_address_check CHECK ((address_check_since IS NULL) = (address_check_sending IS NULL));

-- The addresses changed with « Modifier le débiteur » (06/12/2026) before this migration: a letter asked before such a
-- change never makes the new address « à vérifier ». The history says the SIRET, the address or the person to speak to:
-- the cautious reading takes it as a change of the address.
UPDATE cases c SET address_checked_at = e.at
FROM (SELECT case_id, max(occurred_at) AS at FROM case_events WHERE kind = 'DEBTOR_DETAILS_CHANGED' GROUP BY case_id) e
WHERE e.case_id = c.id;

-- Whoever changes the address of a case, by whatever function (« Modifier le débiteur », the anonymization), checks it
-- anew: the check of the old one is lifted, and a letter asked before says nothing of the new one.
CREATE FUNCTION app.address_changed() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  NEW.address_check_since := NULL;
  NEW.address_check_sending := NULL;
  NEW.address_checked_at := clock_timestamp();
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.address_changed() FROM PUBLIC;
CREATE TRIGGER cases_address_changed BEFORE UPDATE OF debtor_address, debtor_postal_code, debtor_city ON cases FOR EACH ROW
  WHEN ((OLD.debtor_address, OLD.debtor_postal_code, OLD.debtor_city) IS DISTINCT FROM (NEW.debtor_address, NEW.debtor_postal_code, NEW.debtor_city))
  EXECUTE FUNCTION app.address_changed();

-- Read by whoever reads the case; written by the worker when a letter comes back.
GRANT SELECT (address_check_since, address_check_sending) ON cases TO legarec_staff;
GRANT SELECT (address_check_since, address_check_sending, address_checked_at), UPDATE (address_check_since, address_check_sending) ON cases TO legarec_worker;

-- ---------------------------------------------------------------- « Confirmer l'adresse »
GRANT SELECT (address_check_sending), UPDATE (address_check_since, address_check_sending, address_checked_at) ON cases TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- From a case one acts on, never an anonymized one: the check named is lifted, and a line is added to the history of the
-- case. NULL: no such case for the caller; 'CHANGED': the check is not the one confirmed (lifted or replaced meanwhile).
CREATE FUNCTION app.confirm_debtor_address(target uuid, returned uuid) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found_case uuid;
  may boolean;
  waiting uuid;
BEGIN
  IF app.staff_role() IS NULL OR app.staff_role() = 'DEVELOPER' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL, c.address_check_sending INTO found_case, may, waiting
  FROM public.cases c WHERE c.id = target AND app.can_read_case(c.officer_id) FOR UPDATE;
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF waiting IS NULL OR waiting <> returned THEN
    RETURN 'CHANGED';
  END IF;
  UPDATE public.cases c SET address_check_since = NULL, address_check_sending = NULL, address_checked_at = clock_timestamp() WHERE c.id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'ADDRESS_CONFIRMED', 'Adresse confirmée', 'Après un courrier revenu : les courriers peuvent repartir', 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c WHERE c.id = target;
  RETURN 'DONE';
END
$$;
REVOKE ALL ON FUNCTION app.confirm_debtor_address(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.confirm_debtor_address(uuid, uuid) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
