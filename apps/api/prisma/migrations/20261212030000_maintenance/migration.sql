-- Mode maintenance (request of the user, 12/12/2026): switched in Paramètres techniques › Maintenance. While it is on,
-- the API answers 503 to everyone but the Directors and the Developers. Read on each request, before anyone is known:
-- a yes or a no, nothing else of the settings.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.maintenance() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((SELECT s.value = 'true'::jsonb FROM public.settings s WHERE s.key = 'technical.maintenance.enabled'), false)
$$;
GRANT EXECUTE ON FUNCTION app.maintenance() TO legarec_public;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
