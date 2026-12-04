-- What this month has cost so far, shown beside the budget in Paramètres › Assistant IA (03/12/2026): the Director and the
-- Developer only, as the journal; a total, never a case.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.ai_month_spent() RETURNS bigint
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() NOT IN ('DIRECTOR', 'DEVELOPER') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN (SELECT coalesce(sum(s.cost_micro), 0)::bigint FROM public.ai_suggestions s
    WHERE s.created_at >= date_trunc('month', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris');
END
$$;
GRANT EXECUTE ON FUNCTION app.ai_month_spent() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
