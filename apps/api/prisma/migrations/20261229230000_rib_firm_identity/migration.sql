-- The RIB of the payment space prints the bank of the dedicated account, and the legal form and the RCS of the firm at its foot
-- (models of the cabinet, 29/12/2026): the space reads them to find the RIB of the day. Public mentions of the firm.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.firm_payment_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.key, s.value FROM public.settings s
  WHERE s.key IN ('firm.cabinet.holder', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress', 'firm.cabinet.name',
    'firm.cabinet.address', 'firm.cabinet.phone', 'firm.cabinet.email', 'firm.cabinet.siren', 'firm.cabinet.bankName', 'firm.cabinet.legalForm',
    'firm.cabinet.rcs')
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
