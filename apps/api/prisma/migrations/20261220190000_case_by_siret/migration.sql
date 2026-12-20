-- « Par son SIRET, le dossier d'un collègue s'affiche « Accès refusé » » (demande de l'utilisateur du 20/12/2026): the case an
-- address by SIRET names, for those who are told that a case of someone else exists (app.case_exists, question 141), so that
-- the API answers « Accès refusé » rather than « introuvable ». Its identifier alone; nothing of the case is read.
GRANT SELECT (debtor_siret) ON cases TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.case_by_siret(siret text, ref text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT c.id FROM public.cases c
  WHERE coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR app.reads_as_delegate(NULL), false)
    AND c.debtor_siret = $1 AND ($2 IS NULL OR c.reference = $2)
  ORDER BY c.closed_on DESC NULLS FIRST, c.opened_on DESC, c.reference DESC
  LIMIT 1
$$;
REVOKE ALL ON FUNCTION app.case_by_siret(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.case_by_siret(text, text) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
