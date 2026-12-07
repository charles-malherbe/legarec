-- A new message to a contact of a creditor, picked in « Destinataire » (07/12/2026): outside any case, it is filed with that
-- creditor. The creditor of a conversation without a case now names a creditor that exists.

ALTER TABLE conversations ADD CONSTRAINT conversations_creditor_fkey FOREIGN KEY (creditor_id) REFERENCES creditors (id);
ALTER TABLE exchanges ADD CONSTRAINT exchanges_creditor_fkey FOREIGN KEY (creditor_id) REFERENCES creditors (id);

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- A message just queued by its author (app.queue_staff_email), outside any case, in the same transaction: it is filed
-- with the creditor, if its address is a contact of that creditor (22023 otherwise). The author's right to read the
-- creditor is checked before, with their own rights.
CREATE FUNCTION app.link_email_creditor(made uuid, target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  thread uuid;
BEGIN
  SELECT e.conversation_id INTO thread FROM public.exchanges e
  WHERE e.id = made AND e.direction = 'OUT' AND e.state = 'QUEUED' AND e.author_id = app.user_id() AND e.channel::text = 'EMAIL' AND e.case_id IS NULL;
  IF thread IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.exchanges e JOIN public.creditor_contacts k ON k.email = e.counterpart
      WHERE e.id = made AND k.creditor_id = target) THEN
    PERFORM app.refuse('22023');
  END IF;
  UPDATE public.exchanges SET creditor_id = target WHERE id = made;
  UPDATE public.conversations SET creditor_id = target WHERE id = thread AND case_id IS NULL;
END
$$;
REVOKE ALL ON FUNCTION app.link_email_creditor(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.link_email_creditor(uuid, uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
