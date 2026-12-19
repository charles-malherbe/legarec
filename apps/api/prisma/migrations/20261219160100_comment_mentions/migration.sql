-- The colleagues a comment may cite (« @ »), and the notice they receive (request of the user, 19/12/2026). Who may be cited:
-- an active colleague who reads the case, never oneself: a Director (they read every case), the Collection manager unless the
-- case is a Director's, and the colleague of the case. Only who acts on the case writes a comment, so only they are given the
-- list and may tell. The text of the comment never goes into the notice: it says who cited whom, on which case.

-- The notice names its case, as that of a signature.
DO $$
DECLARE
  allowed text;
BEGIN
  SELECT string_agg(quote_literal(kinds.kind), ', ' ORDER BY kinds.kind) INTO allowed
  FROM (
    SELECT m.parts[1] AS kind
    FROM pg_constraint c CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z][A-Z_]*)''', 'g') AS m(parts)
    WHERE c.conrelid = 'public.notifications'::regclass AND c.conname = 'notifications_case'
    UNION
    SELECT 'COMMENT_MENTION'
  ) kinds;
  EXECUTE 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case CHECK '
    || '(case_id IS NULL OR (creditor_id IS NOT NULL AND kind::text IN (' || allowed || ')))';
END
$$;

GRANT SELECT (id, first_name, last_name, role, status) ON users TO legarec_definer;
GRANT SELECT (id, creditor_id, officer_id) ON cases TO legarec_definer;
GRANT INSERT (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count) ON notifications TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The colleagues who may be cited on a case, for whoever acts on it; nobody for anyone else.
CREATE FUNCTION app.case_colleagues(target uuid) RETURNS TABLE (id uuid, first_name text, last_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  officer uuid;
  officer_role text;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    RETURN;
  END IF;
  SELECT c.officer_id INTO officer FROM public.cases c WHERE c.id = target;
  IF NOT FOUND OR NOT coalesce(app.can_act_on_case(officer), false) THEN
    RETURN;
  END IF;
  SELECT u.role::text INTO officer_role FROM public.users u WHERE u.id = officer;
  RETURN QUERY SELECT u.id, u.first_name::text, u.last_name::text FROM public.users u
    WHERE u.status = 'ACTIVE' AND u.id IS DISTINCT FROM app.user_id()
      AND (u.role = 'DIRECTOR' OR (u.role = 'COLLECTION_MANAGER' AND officer_role IS DISTINCT FROM 'DIRECTOR') OR u.id = officer)
    ORDER BY u.first_name, u.last_name;
END
$$;

-- Tells the colleagues cited in a comment just written or changed: those who may not be cited are left out. Gives how many
-- were told.
CREATE FUNCTION app.tell_comment_mention(target uuid, told uuid[]) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  creditor uuid;
  done integer;
BEGIN
  SELECT c.creditor_id INTO creditor FROM public.cases c WHERE c.id = target;
  IF NOT FOUND THEN
    RETURN 0;
  END IF;
  INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
  SELECT colleague.id, 'COMMENT_MENTION'::public.notification_kind, app.user_id(), colleague.id, target, creditor, 1
  FROM app.case_colleagues(target) colleague
  WHERE colleague.id = ANY (told);
  GET DIAGNOSTICS done = ROW_COUNT;
  RETURN done;
END
$$;

REVOKE ALL ON FUNCTION app.case_colleagues(uuid), app.tell_comment_mention(uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.case_colleagues(uuid), app.tell_comment_mention(uuid, uuid[]) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
