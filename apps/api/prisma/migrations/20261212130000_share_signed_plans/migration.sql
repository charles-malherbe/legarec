-- The payment plan signed by its debtor (question 449) reaches its creditor: the signed PDF, written by the worker
-- (`plan-signed`), is shared with the creditor of the case as soon as it exists, as a colleague would share it
-- (app.share_document), and the portal shows « Signé le … par … » on the case (question 450). For the worker alone, on the
-- PDF of one signature: nothing else becomes shared through it.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.share_signed_plan(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.documents d SET shared_with_creditor_at = now()
  FROM public.plan_signatures s
  WHERE s.id = target AND d.id = s.signed_document_id AND d.case_id = s.case_id
    AND d.scan_status = 'CLEAN' AND NOT d.contains_access_code AND d.shared_with_creditor_at IS NULL;
END
$$;
REVOKE ALL ON FUNCTION app.share_signed_plan(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.share_signed_plan(uuid) TO legarec_worker;

-- The plans signed before: their PDF is shared the same way.
UPDATE public.documents d SET shared_with_creditor_at = now()
FROM public.plan_signatures s
WHERE d.id = s.signed_document_id AND d.case_id = s.case_id
  AND d.scan_status = 'CLEAN' AND NOT d.contains_access_code AND d.shared_with_creditor_at IS NULL;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
