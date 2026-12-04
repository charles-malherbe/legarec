-- Download of the documents the team shared with a creditor (question 199): the creditor never reads the key of a file;
-- this function gives it to the API for a document shared on one of its own cases, analysed clean and without any access
-- code, as `app.debtor_file` does for the debtor.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.partner_file(target uuid, OUT storage_key text, OUT kind document_kind)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  own uuid := app.partner_creditor();
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'CREDITOR' OR own IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.storage_key, d.kind INTO storage_key, kind
  FROM public.documents d JOIN public.cases c ON c.id = d.case_id
  WHERE d.id = target AND d.creditor_id = own AND c.creditor_id = own AND d.shared_with_creditor_at IS NOT NULL
    AND d.scan_status = 'CLEAN' AND NOT d.contains_access_code AND d.purged_at IS NULL;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;

GRANT EXECUTE ON FUNCTION app.partner_file(uuid) TO legarec_partner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
