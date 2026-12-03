-- A rate typed by mistake can be removed (03/12/2026): by the Director or the manager on their behalf, from the value the
-- screen showed. Interest is computed from the rates when it is read, so the semester simply has no rate any more.
GRANT DELETE ON interest_rates TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.remove_interest_rate(wanted interest_rate_kind, semester date, expected integer) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('ADMINISTRATIVE') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('rate:' || wanted::text || semester::text, 0));
  IF (SELECT r.rate_bp FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester) IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  DELETE FROM public.interest_rates r WHERE r.kind = wanted AND r.valid_from = semester;
END
$$;
GRANT EXECUTE ON FUNCTION app.remove_interest_rate(interest_rate_kind, date, integer) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
