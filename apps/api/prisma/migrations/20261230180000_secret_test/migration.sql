-- « Tester » a key of the vault (request of the user, 30/12/2026): Société Contacts says whether it accepts it, by the
-- reading of the quotas, which is never counted in the subscription. The outcome only is kept, never what was answered.
ALTER TABLE vault_secrets
  ADD COLUMN test_asked_at timestamptz(3),
  -- Null while the worker asks.
  ADD COLUMN test_outcome text CHECK (test_outcome IN ('ACCEPTED', 'REFUSED', 'SUBSCRIPTION', 'QUOTA', 'UNKNOWN')),
  ADD CONSTRAINT vault_secrets_tested CHECK (test_outcome IS NULL OR test_asked_at IS NOT NULL);
GRANT SELECT (test_asked_at, test_outcome) ON vault_secrets TO legarec_staff;
GRANT SELECT (test_asked_at, test_outcome), UPDATE (test_asked_at, test_outcome) ON vault_secrets TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- As before (migration 20261125210000_vault); the outcome of the previous value goes with it.
CREATE OR REPLACE FUNCTION app.renew_secret(target uuid, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.vault_secrets SET value_cipher = cipher, rotated_at = now(), test_asked_at = NULL, test_outcome = NULL
    WHERE id = target AND kind = 'SERVICE' AND status = 'VALID';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
CREATE FUNCTION app.ask_secret_test(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.vault_secrets SET test_asked_at = now(), test_outcome = NULL
    WHERE id = target AND name = 'SOCIETE_CONTACTS_API_KEY' AND status = 'VALID';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
-- The key as the vault keeps it, encrypted, while its test is awaited: the worker alone calls the provider.
CREATE FUNCTION app.secret_to_test(target uuid, OUT value_cipher bytea, OUT asked_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.value_cipher, s.test_asked_at FROM public.vault_secrets s
  WHERE s.id = target AND s.name = 'SOCIETE_CONTACTS_API_KEY' AND s.status = 'VALID' AND s.test_asked_at IS NOT NULL AND s.test_outcome IS NULL
$$;
-- Of that test alone: renewed or asked again meanwhile, the key keeps nothing of it.
CREATE FUNCTION app.keep_secret_test(target uuid, asked timestamptz, outcome text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.vault_secrets SET test_outcome = outcome WHERE id = target AND test_asked_at = asked AND test_outcome IS NULL
$$;
REVOKE EXECUTE ON FUNCTION app.ask_secret_test(uuid), app.secret_to_test(uuid), app.keep_secret_test(uuid, timestamptz, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.ask_secret_test(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.secret_to_test(uuid), app.keep_secret_test(uuid, timestamptz, text) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
