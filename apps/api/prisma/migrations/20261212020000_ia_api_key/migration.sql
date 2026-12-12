-- The key of the AI provider is named IA_API_KEY (request of the user, 12/12/2026). Renamed in place: the stored key and
-- its history stay; the lines of the audit written before keep the old name.
ALTER TYPE secret_name RENAME VALUE 'AI_API_KEY' TO 'IA_API_KEY';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- The key of the provider, for the worker alone, when it is valid.
CREATE OR REPLACE FUNCTION app.ai_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name = 'IA_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
