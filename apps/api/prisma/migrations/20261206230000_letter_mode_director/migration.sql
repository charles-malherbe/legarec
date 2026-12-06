-- « Mode des courriers » (Paramètres › Cabinet, 05/12/2026): whether the letters are posted for real, with the server in
-- production. The Director alone, like the identity of the firm, never under a delegation.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.save_setting(wanted text, new_value jsonb, version_id uuid, previous bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT (CASE
    WHEN wanted IN ('firm.cabinet.siren', 'firm.cabinet.vat', 'firm.cabinet.iban', 'firm.cabinet.bic', 'firm.cabinet.holder', 'firm.cabinet.bankName',
      'firm.cabinet.chequePayee', 'firm.cabinet.chequeAddress', 'firm.cabinet.letters') THEN coalesce(app.staff_role() = 'DIRECTOR', false)
    WHEN wanted LIKE 'firm.%' THEN app.administers_office()
    WHEN wanted LIKE 'technical.%' THEN app.acts_as_director('TECHNICAL')
    ELSE false
  END) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.settings AS s (key, value, updated_by, on_behalf_of_id) VALUES (wanted, new_value, app.user_id(), app.on_behalf_of())
  ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, version = s.version + 1, updated_by = EXCLUDED.updated_by, on_behalf_of_id = EXCLUDED.on_behalf_of_id, updated_at = now();
  INSERT INTO public.setting_versions (id, key, previous_cipher, changed_by, on_behalf_of_id) VALUES (version_id, wanted, previous, app.user_id(), app.on_behalf_of());
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
