-- Scheduled maintenance (17/12/2026): « Début programmé », « Retour prévu », « Fin automatique », « Prévenir les
-- utilisateurs » and « Message affiché » of Paramètres techniques › Maintenance, read before anyone is known so that the
-- API computes the state from the dates at each request and tells the screens. Those keys of the section alone, each
-- value cut to a length that the screen allows; nothing else of the settings. app.maintenance() and app.maintenance_end()
-- stay, for an API of the release before, during a deployment.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.maintenance_state() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(
    substr(s.key, 23),
    CASE WHEN jsonb_typeof(s.value) = 'string' THEN to_jsonb(left(s.value #>> '{}', 400)) ELSE s.value END
  ), '{}'::jsonb)
  FROM public.settings s
  WHERE s.key IN (
    'technical.maintenance.enabled', 'technical.maintenance.startsAt', 'technical.maintenance.endsAt',
    'technical.maintenance.autoEnd', 'technical.maintenance.notice', 'technical.maintenance.message'
  ) AND jsonb_typeof(s.value) IN ('string', 'boolean')
$$;
REVOKE ALL ON FUNCTION app.maintenance_state() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.maintenance_state() TO legarec_public;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
