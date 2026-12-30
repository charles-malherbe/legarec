-- The signature of the firm in the preview of a letter (request of the user, 30/12/2026): the API reads the image as the worker
-- does. The table still hides its keys from the team; this function gives the one image in use, and nothing else.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.firm_signature_file(OUT storage_key text, OUT kind text)
RETURNS SETOF record
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  RETURN QUERY
  SELECT g.storage_key, g.kind FROM public.director_signatures g
  WHERE g.id = (SELECT s.signature_id FROM app.firm_signer() s);
END
$$;
REVOKE ALL ON FUNCTION app.firm_signature_file() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.firm_signature_file() TO legarec_staff, legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
