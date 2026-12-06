-- « Rattacher à un dossier » (06/12/2026): a document to file joins an open case its reader acts on. Who did it and when stay
-- on the row, for the history of the document; the case says it in its own history, and the audit notes it.

ALTER TABLE documents ADD COLUMN filed_at timestamptz(3), ADD COLUMN filed_by uuid REFERENCES users (id),
  ADD CONSTRAINT documents_filed CHECK ((filed_at IS NULL) = (filed_by IS NULL) AND (filed_at IS NULL OR case_id IS NOT NULL));
GRANT SELECT (filed_at, filed_by) ON documents TO legarec_staff;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (author_id, original_name), UPDATE (filed_at, filed_by) ON documents TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.file_document(target uuid, wanted_case uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  filed record;
  joined record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  -- As its reader sees it (policy staff_to_file): of no case, and the manager's or one's own. Neither the file of a debtor
  -- nor the deposit of a creditor, which their message or their claim takes; neither erased nor blocked by the antivirus.
  SELECT d.id, d.original_name INTO filed FROM public.documents d
  WHERE d.id = target AND d.case_id IS NULL AND d.uploaded_by_debtor IS NULL AND d.uploaded_by_creditor IS NULL AND d.purged_at IS NULL
    AND d.scan_status IN ('PENDING', 'CLEAN') AND (app.staff_role() = 'COLLECTION_MANAGER' OR d.author_id = app.user_id())
  FOR UPDATE OF d;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  -- An open case one acts on, which stays open until the end of the transaction.
  SELECT c.id, c.creditor_id INTO joined FROM public.cases c
  WHERE c.id = wanted_case AND c.closed_on IS NULL AND app.can_act_on_case(c.officer_id)
  FOR SHARE OF c;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.documents d SET case_id = joined.id, creditor_id = joined.creditor_id, filed_at = now(), filed_by = app.user_id() WHERE d.id = target;
  PERFORM app.add_case_event(joined.id, 'DOCUMENT_FILED', 'Document rattaché au dossier', filed.original_name, 'info', false);
  PERFORM app.log('DOCUMENT_FILED', 'document', target, '{}');
END
$$;
REVOKE ALL ON FUNCTION app.file_document(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.file_document(uuid, uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
