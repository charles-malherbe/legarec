-- A case read by whoever does not act on it (the Director on the case of someone else) is noted in the journal, no longer in
-- the history of the case (30/12/2026). Still once an hour. The lines already in a history stay there, append-only: the API
-- shows them no more.
GRANT SELECT (action, entity_id) ON audit_log TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.note_consultation(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.cases c WHERE c.id = target AND app.can_read_case(c.officer_id) AND NOT app.can_act_on_case(c.officer_id))
    AND NOT EXISTS (
      SELECT 1 FROM public.audit_log a
      WHERE a.actor_id = app.actor_id() AND a.occurred_at > now() - interval '1 hour' AND a.action = 'CASE_VIEWED' AND a.entity_id = target
    ) THEN
    PERFORM app.log('CASE_VIEWED', 'case', target, '{}'::jsonb);
  END IF;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
