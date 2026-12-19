-- The key of the enrichment service moves to Secrets et clés (request of the user, 19/12/2026: « Améliorer Secrets et clés
-- supprimer les inutiles et ajouter les manquantes »). It was ENRICHMENT_API_KEY in /etc/legarec/api.env, outside the closed
-- list of the values a file of the server may hold (CLAUDE.md, « Secrets uniquement côté serveur »). The file still works
-- while the vault holds no key: the vault wins as soon as one is saved.

-- A value of the type once this migration is over: below, only the text of its name is compared.
ALTER TYPE secret_name ADD VALUE 'ENRICHMENT_API_KEY' AFTER 'GOCARDLESS_SECRET_KEY';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The key, for the colleagues who may send a file (« Enrichissement »: the Director and the Collection manager), read in the
-- transaction of their request; never for anyone else.
CREATE FUNCTION app.enrichment_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR coalesce(app.staff_role()::text, '') NOT IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'ENRICHMENT_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;

REVOKE EXECUTE ON FUNCTION app.enrichment_key() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enrichment_key() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
