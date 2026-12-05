-- « Transférer » of the page E-mails (lot R): a message received is forwarded, from the mailbox of its author, to a colleague
-- only, never outside the firm. The colleagues offered are those who may read the case of the message, as their role says
-- (the Director all cases; the manager theirs, those of the claims officers and those without one; a claims officer theirs);
-- for a message without a case, the whole team. Never the Developer, who reads no case, nor an account not active.

GRANT SELECT (id, email, role, status, first_name, last_name) ON users TO legarec_definer;
GRANT SELECT (id, kind, case_id, mailbox_id) ON conversations TO legarec_definer;
GRANT SELECT (id, officer_id) ON cases TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Nothing for whoever cannot act on the conversation: the same rule as an answer.
CREATE FUNCTION app.forward_recipients(thread uuid) RETURNS TABLE (id uuid, name text, address text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  found_case uuid;
  box uuid;
  officer uuid;
  officer_role text;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.user_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.case_id, c.mailbox_id INTO found_case, box FROM public.conversations c WHERE c.id = thread AND c.kind = 'EMAIL';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF found_case IS NULL THEN
    IF NOT app.handles_mailbox(box) THEN
      RETURN;
    END IF;
  ELSE
    SELECT k.officer_id INTO officer FROM public.cases k WHERE k.id = found_case;
    IF NOT app.can_act_on_case(officer) THEN
      RETURN;
    END IF;
    SELECT u.role::text INTO officer_role FROM public.users u WHERE u.id = officer;
  END IF;
  RETURN QUERY SELECT u.id, (u.first_name || ' ' || u.last_name)::text, u.email::text FROM public.users u
  WHERE u.status = 'ACTIVE' AND u.id <> app.user_id() AND u.email::text LIKE '%@legarec.fr'
    AND u.role IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER')
    AND (found_case IS NULL OR CASE u.role::text
      WHEN 'DIRECTOR' THEN true
      WHEN 'COLLECTION_MANAGER' THEN officer IS NULL OR officer = u.id OR officer_role = 'CLAIMS_OFFICER'
      ELSE officer = u.id
    END)
  ORDER BY u.last_name, u.first_name, u.id;
END
$$;
REVOKE ALL ON FUNCTION app.forward_recipients(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.forward_recipients(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
