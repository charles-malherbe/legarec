-- Le RIB de l'espace de paiement porte l'adresse, le téléphone, l'e-mail et le SIREN du cabinet (26/12/2026) : l'API, qui
-- retrouve le PDF par l'empreinte de ses valeurs, lit donc les mêmes que le worker. Rien de confidentiel : ces mentions sont
-- déjà imprimées sur chaque courrier. Mêmes droits qu'avant (CREATE OR REPLACE).
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.firm_payment_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.key, s.value FROM public.settings s
  WHERE s.key IN ('firm.cabinet.holder', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress', 'firm.cabinet.name',
    'firm.cabinet.address', 'firm.cabinet.phone', 'firm.cabinet.email', 'firm.cabinet.siren')
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
