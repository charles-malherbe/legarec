-- The personal link and QR code of a letter (30/12/2026): written by the worker as the letter is, and read by
-- app.debtor_link, which fills in the SIREN or the reference of the case and never the code. The token itself is kept
-- nowhere, only its digest. One link per case, its year of validity renewed by each letter; a revoked one stays revoked.
-- The card « Espace paiement » of the case hands out the same link, to whoever acts on the case.
-- False when the debtor has nothing to fill in (a company without a SIREN): the letter then gives the address alone.
GRANT SELECT (id, debtor_id, creditor_id, reference, anonymized_at) ON cases TO legarec_definer;
GRANT SELECT (id, kind, siren) ON debtors TO legarec_definer;
GRANT INSERT (debtor_id, case_id, creditor_id, token_hash, channel, expires_at), UPDATE (expires_at) ON debtor_links TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET ROLE legarec_definer;
CREATE FUNCTION app.keep_letter_link(target uuid, hash bytea) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF octet_length(hash) IS DISTINCT FROM 32 OR NOT coalesce(
    app.actor_kind() = 'SYSTEM'
    OR (app.actor_kind() = 'STAFF' AND EXISTS (SELECT 1 FROM public.cases c WHERE c.id = target AND app.can_act_on_case(c.officer_id))), false) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.debtor_links AS l (debtor_id, case_id, creditor_id, token_hash, channel, expires_at)
  SELECT c.debtor_id, c.id, c.creditor_id, hash, 'LETTER', now() + interval '1 year'
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id
  WHERE c.id = target AND c.anonymized_at IS NULL AND (d.kind = 'INDIVIDUAL' OR d.siren IS NOT NULL)
  ON CONFLICT (token_hash) DO UPDATE SET expires_at = excluded.expires_at WHERE l.case_id = excluded.case_id;
  RETURN FOUND;
END
$$;
REVOKE ALL ON FUNCTION app.keep_letter_link(uuid, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.keep_letter_link(uuid, bytea) TO legarec_worker, legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
