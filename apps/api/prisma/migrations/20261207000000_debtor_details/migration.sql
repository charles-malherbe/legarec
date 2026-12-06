-- « Modifier le débiteur » (06/12/2026): the SIRET, the address and the person to speak to that a case knows of its debtor,
-- changed by the Director or the Collection manager from a case they act on, never from an anonymized one. A SIRET belongs
-- to the SIREN of the debtor when it has one. One line in the history of the case; the audit is written by the API.
GRANT UPDATE (debtor_siret, debtor_address, debtor_postal_code, debtor_city, contact_name, contact_title) ON cases TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.change_debtor_details(target uuid, wanted_siret text, wanted_address text, wanted_postal_code text, wanted_city text,
  wanted_contact_name text, wanted_contact_title text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  number text;
  may boolean;
  found_case uuid;
BEGIN
  IF app.staff_role() IS NULL OR app.staff_role() NOT IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, d.siren, app.can_act_on_case(c.officer_id) AND c.anonymized_at IS NULL AND d.anonymized_at IS NULL INTO found_case, number, may
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
  WHERE c.id = target AND app.can_read_case(c.officer_id);
  IF found_case IS NULL THEN
    RETURN NULL;
  END IF;
  IF NOT may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF wanted_siret IS NOT NULL AND (wanted_siret !~ '^\d{14}$' OR (number IS NOT NULL AND left(wanted_siret, 9) <> number)) THEN
    RETURN 'SIRET';
  END IF;
  UPDATE public.cases c SET debtor_siret = wanted_siret, debtor_address = wanted_address, debtor_postal_code = wanted_postal_code,
    debtor_city = wanted_city, contact_name = wanted_contact_name, contact_title = wanted_contact_title
  WHERE c.id = target;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  SELECT c.id, c.creditor_id, 'DEBTOR_DETAILS_CHANGED', 'Coordonnées du débiteur modifiées', 'SIRET, adresse ou interlocuteur', 'info',
    app.actor_kind(), app.actor_id(), app.actor_label(), app.on_behalf_of()
  FROM public.cases c WHERE c.id = target;
  RETURN 'DONE';
END
$$;
REVOKE ALL ON FUNCTION app.change_debtor_details(uuid, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.change_debtor_details(uuid, text, text, text, text, text, text) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
