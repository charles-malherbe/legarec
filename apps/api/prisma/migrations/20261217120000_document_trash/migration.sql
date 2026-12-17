-- « Mettre à la corbeille » (demande de l'utilisateur du 17/12/2026): the Director, the Responsable du recouvrement and the
-- Developer acting for the Director under the administrative delegation put a document in the trash, from « Tous les
-- documents » or « Documents » of a case. It leaves every list, every portal and every task at once (policy not_trashed),
-- stays 30 days in « Corbeille », where they may restore it, then is erased by the night (app.purge_trash), its file with
-- the documents already erased (maintenance, eraseFiles).
--
-- Never a proof: what was sent or received by the post (sendings, their acknowledgments and proofs of filing), the
-- original kept with the access code, a receipt, a payment plan signed or to sign, a file of a message or of an answer to
-- a creditor, a document kept for the accounting, or a document the creditor or the debtor sees. Never while ClamAV reads it.

ALTER TABLE documents ADD COLUMN trashed_at timestamptz(3), ADD COLUMN trashed_by uuid REFERENCES users (id),
  ADD CONSTRAINT documents_trashed CHECK ((trashed_at IS NULL) = (trashed_by IS NULL));
CREATE INDEX documents_trash ON documents (trashed_at) WHERE trashed_at IS NOT NULL AND purged_at IS NULL;

-- Out of sight for everyone but the functions below and the retention.
CREATE POLICY not_trashed ON documents AS RESTRICTIVE FOR SELECT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker USING (trashed_at IS NULL);

GRANT SELECT (trashed_at, trashed_by) ON documents TO legarec_staff;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (trashed_at, trashed_by, retention_class, source, author_id, visible_to_debtor, shared_with_creditor_at, uploaded_by_debtor,
  uploaded_by_creditor, purged_at, title, original_name, category, kind, size_bytes, created_at, creditor_id),
  UPDATE (trashed_at, trashed_by) ON documents TO legarec_definer;
GRANT SELECT (document_id, acknowledgment_id, filing_proof_id) ON sendings TO legarec_definer;
GRANT SELECT (document_id, signed_document_id) ON plan_signatures TO legarec_definer;
GRANT SELECT (document_id) ON sealed_letters, receipts, portal_message_attachments, creditor_request_attachments TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- Who may empty or fill the trash at all: the Director, the manager, the Developer acting for the Director.
CREATE FUNCTION app.may_trash() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app.actor_kind() = 'STAFF' AND coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER') OR app.reads_as_delegate(NULL), false)
$$;

-- A document as this person may trash or restore it: of a case one acts on, or to be filed and seen (policy staff_to_file).
CREATE FUNCTION app.trash_reader(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((
    SELECT CASE WHEN d.case_id IS NULL
      THEN d.uploaded_by_debtor IS NULL AND d.uploaded_by_creditor IS NULL
        AND (app.staff_role() = 'COLLECTION_MANAGER' OR app.reads_as_delegate(NULL) OR d.author_id = app.user_id())
      ELSE EXISTS (SELECT 1 FROM public.cases c WHERE c.id = d.case_id AND app.can_act_on_case(c.officer_id))
    END
    FROM public.documents d WHERE d.id = target AND d.purged_at IS NULL), false)
$$;

-- Why a document stays: null when it may go to the trash.
CREATE FUNCTION app.trash_refusal(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN d.scan_status = 'PENDING' THEN 'NOT_SCANNED'
    WHEN d.shared_with_creditor_at IS NOT NULL OR d.visible_to_debtor THEN 'COMMUNICATED'
    WHEN d.retention_class = 'ACCOUNTING' OR d.source = 'PROVIDER'
      OR EXISTS (SELECT 1 FROM public.sendings s WHERE d.id IN (s.document_id, s.acknowledgment_id, s.filing_proof_id))
      OR EXISTS (SELECT 1 FROM public.plan_signatures p WHERE d.id IN (p.document_id, p.signed_document_id))
      OR EXISTS (SELECT 1 FROM public.sealed_letters l WHERE l.document_id = d.id)
      OR EXISTS (SELECT 1 FROM public.receipts r WHERE r.document_id = d.id)
      OR EXISTS (SELECT 1 FROM public.portal_message_attachments a WHERE a.document_id = d.id)
      OR EXISTS (SELECT 1 FROM public.creditor_request_attachments a WHERE a.document_id = d.id)
      THEN 'KEPT_AS_PROOF'
  END
  FROM public.documents d WHERE d.id = target AND app.trash_reader(target)
$$;

CREATE FUNCTION app.trash_document(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  trashed record;
BEGIN
  IF NOT app.may_trash() OR NOT app.trash_reader(target) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.id, d.case_id, d.original_name INTO trashed FROM public.documents d
  WHERE d.id = target AND d.trashed_at IS NULL AND d.purged_at IS NULL FOR UPDATE OF d;
  IF NOT FOUND OR app.trash_refusal(target) IS NOT NULL THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.documents d SET trashed_at = now(), trashed_by = app.user_id() WHERE d.id = target;
  IF trashed.case_id IS NOT NULL THEN
    PERFORM app.add_case_event(trashed.case_id, 'DOCUMENT_TRASHED', 'Document mis à la corbeille', trashed.original_name, 'info', false);
  END IF;
  PERFORM app.log('DOCUMENT_TRASHED', 'document', target, '{}');
END
$$;

CREATE FUNCTION app.restore_document(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  restored record;
BEGIN
  IF NOT app.may_trash() OR NOT app.trash_reader(target) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.id, d.case_id, d.original_name INTO restored FROM public.documents d
  WHERE d.id = target AND d.trashed_at IS NOT NULL AND d.purged_at IS NULL FOR UPDATE OF d;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.documents d SET trashed_at = NULL, trashed_by = NULL WHERE d.id = target;
  IF restored.case_id IS NOT NULL THEN
    PERFORM app.add_case_event(restored.case_id, 'DOCUMENT_RESTORED', 'Document restauré de la corbeille', restored.original_name, 'info', false);
  END IF;
  PERFORM app.log('DOCUMENT_RESTORED', 'document', target, '{}');
END
$$;

-- « Corbeille »: what this person may restore, the most recent first.
CREATE FUNCTION app.trashed_documents() RETURNS TABLE (id uuid, case_id uuid, creditor_id uuid, category document_category, kind document_kind,
  title text, original_name text, size_bytes integer, created_at timestamptz, trashed_at timestamptz, trashed_by uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT d.id, d.case_id, d.creditor_id, d.category, d.kind, d.title, d.original_name, d.size_bytes, d.created_at, d.trashed_at, d.trashed_by
  FROM public.documents d
  WHERE app.may_trash() AND d.trashed_at IS NOT NULL AND d.purged_at IS NULL AND app.trash_reader(d.id)
  ORDER BY d.trashed_at DESC, d.id DESC
$$;

REVOKE ALL ON FUNCTION app.may_trash(), app.trash_reader(uuid), app.trash_refusal(uuid), app.trash_document(uuid), app.restore_document(uuid),
  app.trashed_documents() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.may_trash(), app.trash_reader(uuid), app.trash_refusal(uuid), app.trash_document(uuid), app.restore_document(uuid),
  app.trashed_documents() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Every night: what has been 30 days in the trash is erased as the purge erases (title, name, purged_at); its file goes
-- with the next step. Written by the forgetter, called by the retention through the definer, as the accounting.
GRANT SELECT (trashed_at) ON documents TO legarec_forgetter;
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE FUNCTION app.forget_trash() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held uuid[];
BEGIN
  SELECT coalesce(array_agg(old.id), '{}') INTO held FROM (
    SELECT d.id FROM public.documents d
    WHERE d.trashed_at < now() - interval '30 days' AND d.purged_at IS NULL
    ORDER BY d.id LIMIT 1000 FOR UPDATE OF d SKIP LOCKED) old;
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now() WHERE d.id = ANY (held);
  RETURN cardinality(held);
END
$$;
REVOKE ALL ON FUNCTION app.forget_trash() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.forget_trash() TO legarec_definer;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.purge_trash() RETURNS integer
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app.forget_trash()
$$;
REVOKE ALL ON FUNCTION app.purge_trash() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.purge_trash() TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
