-- Question 273 : « Télécharger le RIB (PDF) » du portail paiement. Un seul RIB, celui du compte dédié du cabinet, sans
-- rien d'aucun dossier : le worker l'écrit dans les dix minutes qui suivent un changement du titulaire, de l'IBAN, du BIC
-- ou du nom du cabinet (Paramètres › Cabinet), l'API le sert à tout visiteur, identifié ou non. Rien tant qu'une de ces
-- valeurs est vide ou entre crochets.

-- One row: the PDF of the values it was written from (their SHA-256), replaced when they change.
CREATE TABLE firm_ribs (
  values_sha256 text PRIMARY KEY CHECK (values_sha256 ~ '^[0-9a-f]{64}$'),
  pdf bytea NOT NULL CHECK (octet_length(pdf) <= 2097152),
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CALL app.secure('firm_ribs');
-- The worker writes it, and removes the one of former values.
CREATE POLICY worker_all ON firm_ribs TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (values_sha256), INSERT (values_sha256, pdf), DELETE ON firm_ribs TO legarec_worker;
-- Read by `app.firm_rib` alone.
CREATE POLICY definer_read ON firm_ribs FOR SELECT TO legarec_definer USING (true);
GRANT SELECT (values_sha256, pdf) ON firm_ribs TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The RIB of these values, for any visitor of the payment space; NULL while the worker has not written it.
CREATE FUNCTION app.firm_rib(wanted text) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT r.pdf FROM public.firm_ribs r WHERE r.values_sha256 = wanted
$$;
REVOKE ALL ON FUNCTION app.firm_rib(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.firm_rib(text) TO legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
