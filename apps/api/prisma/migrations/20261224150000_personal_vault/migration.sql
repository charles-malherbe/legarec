-- « Coffre » of Mon compte (24/12/2026): the sign-ins of the sites a member of the team uses. Theirs alone: no role reads the
-- lines of someone else, the Director and the Developer included. Everything typed is encrypted by the API, each value bound
-- to its line and column: the database knows whose line it is and when it changed, nothing more.

CREATE TABLE personal_vault_entries (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id uuid NOT NULL REFERENCES users (id),
  -- Name, site and login, for the list.
  details_cipher bytea NOT NULL CHECK (octet_length(details_cipher) BETWEEN 34 AND 8192),
  -- Password and note, opened one at a time after a proof of identity.
  secret_cipher bytea NOT NULL CHECK (octet_length(secret_cipher) BETWEEN 34 AND 16384),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX personal_vault_entries_user ON personal_vault_entries (user_id);
CALL app.secure('personal_vault_entries');
CREATE POLICY own ON personal_vault_entries TO legarec_staff
  USING (user_id = (SELECT app.user_id()) AND (SELECT app.staff_role()) IS NOT NULL)
  WITH CHECK (user_id = (SELECT app.user_id()) AND (SELECT app.staff_role()) IS NOT NULL);
-- Never the encrypted values: read by the two functions below, one's own lines alone.
GRANT SELECT (id, user_id, updated_at), INSERT (id, user_id, details_cipher, secret_cipher),
  UPDATE (details_cipher, secret_cipher, updated_at), DELETE ON personal_vault_entries TO legarec_staff;

-- Gone with the account, removed or anonymized (`app.remove_member`), before the key to the account is checked. An account
-- only disabled keeps its lines: it may be enabled again.
CREATE POLICY definer_all ON personal_vault_entries TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT (id, user_id, details_cipher, secret_cipher, updated_at), DELETE ON personal_vault_entries TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.my_vault() RETURNS TABLE (id uuid, details_cipher bytea, updated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.id, v.details_cipher, v.updated_at FROM public.personal_vault_entries v
  WHERE v.user_id = app.user_id() AND app.staff_role() IS NOT NULL
$$;
CREATE FUNCTION app.my_vault_secret(target uuid) RETURNS bytea
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.secret_cipher FROM public.personal_vault_entries v
  WHERE v.id = target AND v.user_id = app.user_id() AND app.staff_role() IS NOT NULL
$$;
REVOKE ALL ON FUNCTION app.my_vault(), app.my_vault_secret(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.my_vault(), app.my_vault_secret(uuid) TO legarec_staff;
CREATE FUNCTION app.forget_personal_vault() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.personal_vault_entries WHERE user_id = OLD.id;
  RETURN CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
END
$$;
REVOKE ALL ON FUNCTION app.forget_personal_vault() FROM PUBLIC;
-- For the two triggers below, created by the owner of the tables.
GRANT EXECUTE ON FUNCTION app.forget_personal_vault() TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
CREATE TRIGGER forget_personal_vault BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION app.forget_personal_vault();
CREATE TRIGGER forget_personal_vault_anonymized BEFORE UPDATE OF anonymized_at ON users
  FOR EACH ROW WHEN (NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_personal_vault();
