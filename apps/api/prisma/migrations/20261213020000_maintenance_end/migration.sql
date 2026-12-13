-- « Retour prévu » of the maintenance (13/12/2026): the text typed in Paramètres techniques › Maintenance, read before
-- anyone is known so that the maintenance page counts down to it. Nothing else of the settings.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.maintenance_end() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT left(s.value #>> '{}', 40) FROM public.settings s WHERE s.key = 'technical.maintenance.endsAt' AND jsonb_typeof(s.value) = 'string'
$$;
REVOKE ALL ON FUNCTION app.maintenance_end() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.maintenance_end() TO legarec_public;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
