-- A key revoked by the Director is deleted rather than kept as an empty row (its value was already erased):
-- Paramètres techniques › Secrets et clés no longer lists it. The audit log keeps who revoked it and when.

ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE status = 'REVOKED';
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;

GRANT DELETE ON vault_secrets TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The Developer asks for it, the Director decides; decided, the key is gone.
CREATE OR REPLACE FUNCTION app.revoke_secret(target uuid) RETURNS secret_status
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  director constant boolean := app.staff_role() = 'DIRECTOR';
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF director THEN
    DELETE FROM public.vault_secrets WHERE id = target AND kind = 'SERVICE' AND status <> 'REVOKED';
  ELSE
    UPDATE public.vault_secrets SET status = 'REVOKE_PENDING', requested_by = app.user_id() WHERE id = target AND kind = 'SERVICE' AND status = 'VALID';
  END IF;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  RETURN CASE WHEN director THEN 'REVOKED' ELSE 'REVOKE_PENDING' END;
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
