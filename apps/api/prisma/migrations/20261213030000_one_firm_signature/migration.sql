-- One signature for all the Directors (request of the user, 13/12/2026): the image of the signature is the firm's, no longer
-- each Director's. Any Director puts it, replaces it or withdraws it; the letters carry the latest one found clean and not
-- withdrawn, whoever put it and whoever is the Directeur signataire, who still gives the name of the quotes and invoices.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.firm_signer(OUT director_id uuid, OUT first_name text, OUT last_name text, OUT chosen boolean, OUT signature_id uuid)
RETURNS SETOF record
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  wanted uuid;
BEGIN
  SELECT CASE WHEN s.value #>> '{}' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (s.value #>> '{}')::uuid END INTO wanted
  FROM public.settings s WHERE s.key = 'firm.signature.director';
  RETURN QUERY
  SELECT u.id, u.first_name, u.last_name, u.id IS NOT DISTINCT FROM wanted,
    (SELECT g.id FROM public.director_signatures g WHERE g.scan_status = 'CLEAN' AND g.withdrawn_at IS NULL
     ORDER BY g.created_at DESC, g.id DESC LIMIT 1)
  FROM public.users u WHERE u.role = 'DIRECTOR' AND u.status = 'ACTIVE'
  ORDER BY u.id IS NOT DISTINCT FROM wanted DESC, u.created_at, u.id LIMIT 1;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Any Director withdraws the firm's image; each image still says who put it (`director_id`, their own on insert).
DROP POLICY staff_withdraw ON director_signatures;
CREATE POLICY staff_withdraw ON director_signatures FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND withdrawn_at IS NULL)
  WITH CHECK (withdrawn_at IS NOT NULL);
