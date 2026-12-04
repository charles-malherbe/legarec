-- Sending an invoice or a credit note of the firm to its creditor (lot S, V3 of the proposals): a message of a colleague
-- from their own OVH mailbox, outside any case, to a contact of that creditor, with the PDF of the document joined. The
-- worker writes the PDF as the message leaves, with the rights of its author (those of the billing); nothing is kept.
-- No foreign key: the document is kept ten years, the message less; a document gone keeps the message from leaving.

ALTER TABLE exchanges ADD COLUMN billing_document_id uuid;
GRANT SELECT (billing_document_id) ON exchanges TO legarec_worker;
GRANT SELECT (counterpart), UPDATE (billing_document_id) ON exchanges TO legarec_definer;
GRANT SELECT (creditor_id, email) ON creditor_contacts TO legarec_definer;
CREATE POLICY definer_read ON creditor_contacts FOR SELECT TO legarec_definer USING (true);

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The creditor of an invoice or a credit note, for whoever may read the billing (Director, or the Collection manager with
-- the administrative delegation): its contacts are those a document may be sent to.
CREATE FUNCTION app.billing_creditor(target uuid) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  found uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.creditor_id INTO found FROM public.billing_documents d WHERE d.id = target;
  IF found IS NULL THEN
    PERFORM app.refuse('LG404');
  END IF;
  RETURN found;
END
$$;
REVOKE ALL ON FUNCTION app.billing_creditor(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.billing_creditor(uuid) TO legarec_staff;

-- A message just queued by its author (app.queue_staff_email), outside any case, in the same transaction: it takes the
-- PDF of the document, if its address is a contact of the creditor of that document (22023 otherwise).
CREATE FUNCTION app.attach_billing_document(made uuid, target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  creditor uuid := app.billing_creditor(target);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.exchanges e WHERE e.id = made AND e.direction = 'OUT' AND e.state = 'QUEUED'
      AND e.author_id = app.user_id() AND e.channel::text = 'EMAIL' AND e.case_id IS NULL) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exchanges e JOIN public.creditor_contacts k ON k.email = e.counterpart
      WHERE e.id = made AND k.creditor_id = creditor) THEN
    PERFORM app.refuse('22023');
  END IF;
  UPDATE public.exchanges SET billing_document_id = target WHERE id = made;
END
$$;
REVOKE ALL ON FUNCTION app.attach_billing_document(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attach_billing_document(uuid, uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
