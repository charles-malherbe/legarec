-- « Joindre le relevé de compte » of the messages of the team (question 240, lot S): the e-mail written from a case, or the
-- answer in a conversation of a case, leaves with the account statement of that case in PDF, written by the worker as it
-- sends it (what the debtor owes that day, and what was paid). The statement is never kept: it is written again for each
-- message.

ALTER TABLE exchanges ADD COLUMN with_statement boolean NOT NULL DEFAULT false;
GRANT SELECT (with_statement) ON exchanges TO legarec_worker;
GRANT UPDATE (with_statement) ON exchanges TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- A message just queued by its author (app.queue_staff_email), in the same transaction: it takes the statement of its
-- case. Refused for a message of another, one already gone, or one outside a case.
CREATE FUNCTION app.attach_statement(made uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.exchanges e SET with_statement = true
  WHERE e.id = made AND e.direction = 'OUT' AND e.state = 'QUEUED' AND e.author_id = app.user_id() AND e.channel::text = 'EMAIL'
    AND e.case_id IS NOT NULL;
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
END
$$;
REVOKE ALL ON FUNCTION app.attach_statement(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attach_statement(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
