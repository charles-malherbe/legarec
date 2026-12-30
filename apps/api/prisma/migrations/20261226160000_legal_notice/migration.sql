-- The legal notice of the three portals (request of the user, 26/12/2026: « Remplis les mentions légales d'après le
-- SIREN »): what the firm typed, or took from the register, in Paramètres › Cabinet, read before anyone is known. Those
-- keys alone, which the law makes public; never the bank account, nor anything else of the settings.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.legal_notice() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(jsonb_object_agg(substr(s.key, 14), left(s.value #>> '{}', 400)), '{}'::jsonb)
  FROM public.settings s
  WHERE s.key IN (
    'firm.cabinet.name', 'firm.cabinet.address', 'firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.legalForm',
    'firm.cabinet.rcs', 'firm.cabinet.publisher', 'firm.cabinet.host', 'firm.cabinet.hostAddress', 'firm.cabinet.hostPhone'
  ) AND jsonb_typeof(s.value) = 'string'
$$;
REVOKE ALL ON FUNCTION app.legal_notice() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.legal_notice() TO legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
