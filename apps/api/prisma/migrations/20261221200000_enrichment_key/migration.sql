-- The key of the enrichment service moves to Secrets et clés (request of the user, 19/12/2026: « Améliorer Secrets et clés
-- supprimer les inutiles et ajouter les manquantes »). It was ENRICHMENT_API_KEY in /etc/legarec/api.env, outside the closed
-- list of the values a file of the server may hold (CLAUDE.md, « Secrets uniquement côté serveur »). The file still works
-- while the vault holds no key: the vault wins as soon as one is saved.

-- A value of the type once this migration is over: below, only the text of its name is compared.
ALTER TYPE secret_name ADD VALUE 'ENRICHMENT_API_KEY' AFTER 'GOCARDLESS_SECRET_KEY';

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The key as the vault keeps it, encrypted: only the API can open it. For the roles of the portals (legarec_auth: the page open to anyone) and no longer for the
-- Director and the Collection manager alone: since 19/12/2026 the service also checks an address as it is typed, by any
-- colleague and on the two other portals. Who may send a file stays decided by the routes.
CREATE FUNCTION app.enrichment_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'ENRICHMENT_API_KEY' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1
$$;

REVOKE EXECUTE ON FUNCTION app.enrichment_key() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.enrichment_key() TO legarec_staff, legarec_partner, legarec_debtor, legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
