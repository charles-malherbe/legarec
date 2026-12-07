-- Service accounts (lot X): how n8n calls the API (`/service`), never PostgreSQL. Created, renewed and revoked in
-- Paramètres techniques › Intégrations et API by the Director, or the Developer with the technical delegation. The token
-- is drawn by the API and shown once: only its keyed digest is kept here, and it is erased at the revocation. Rights are
-- a closed list of scopes; `STATUS` alone for now (`GET /service/whoami`), the others come with their routes (question 395).

CREATE TYPE service_scope AS ENUM ('STATUS');

CREATE TABLE service_accounts (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
  scopes service_scope[] NOT NULL CHECK (cardinality(scopes) BETWEEN 1 AND 20 AND array_position(scopes, NULL) IS NULL),
  token_hash bytea UNIQUE CHECK (octet_length(token_hash) = 32),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  renewed_at timestamptz(3) NOT NULL DEFAULT now(),
  revoked_at timestamptz(3),
  revoked_by uuid REFERENCES users (id),
  last_used_at timestamptz(3),
  -- A revoked account keeps no digest: nothing could ever open it again.
  CONSTRAINT service_accounts_revoked CHECK ((revoked_at IS NULL) = (token_hash IS NOT NULL) AND (revoked_at IS NULL) = (revoked_by IS NULL))
);
-- Two live accounts never share a name: the screen and the audit tell them apart by it.
CREATE UNIQUE INDEX service_accounts_live_name ON service_accounts (name) WHERE revoked_at IS NULL;
CALL app.secure('service_accounts');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, name, scopes, token_hash, revoked_at, last_used_at), INSERT (id, name, scopes, token_hash, created_by),
  UPDATE (token_hash, renewed_at, revoked_at, revoked_by, last_used_at) ON service_accounts TO legarec_definer;
CREATE POLICY definer_all ON service_accounts TO legarec_definer USING (true) WITH CHECK (true);
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.create_service_account(wanted_id uuid, wanted_name text, wanted_scopes service_scope[], digest bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  IF EXISTS (SELECT 1 FROM public.service_accounts a WHERE a.name = wanted_name AND a.revoked_at IS NULL) THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.service_accounts (id, name, scopes, token_hash, created_by) VALUES (wanted_id, wanted_name, wanted_scopes, digest, app.user_id());
END
$$;
-- A new token: the previous one stops at once.
CREATE FUNCTION app.renew_service_account(target uuid, digest bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.service_accounts SET token_hash = digest, renewed_at = now() WHERE id = target AND revoked_at IS NULL;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
-- At once, without the agreement of anyone else: a token that leaked must stop now.
CREATE FUNCTION app.revoke_service_account(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.service_accounts SET token_hash = NULL, revoked_at = now(), revoked_by = app.user_id() WHERE id = target AND revoked_at IS NULL;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
-- For the authentication of `/service` alone: the live account whose token has one of these digests (current key, then
-- the previous one while it is renewed), with its scopes. Its last use is written once a minute at most.
CREATE FUNCTION app.resume_service_account(hashes text[]) RETURNS TABLE (account_id uuid, scopes text[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'ANONYMOUS' OR cardinality(hashes) > 4 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT a.id, a.scopes, a.last_used_at INTO known FROM public.service_accounts a
  WHERE a.token_hash = ANY (app.digests(hashes)) AND a.revoked_at IS NULL;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF known.last_used_at IS NULL OR known.last_used_at < now() - interval '1 minute' THEN
    UPDATE public.service_accounts a SET last_used_at = now() WHERE a.id = known.id AND a.revoked_at IS NULL;
  END IF;
  RETURN QUERY SELECT known.id, known.scopes::text[];
END
$$;
REVOKE ALL ON FUNCTION app.create_service_account(uuid, text, service_scope[], bytea), app.renew_service_account(uuid, bytea),
  app.revoke_service_account(uuid), app.resume_service_account(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.create_service_account(uuid, text, service_scope[], bytea), app.renew_service_account(uuid, bytea),
  app.revoke_service_account(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.resume_service_account(text[]) TO legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Paramètres techniques: everything but the digest.
CREATE POLICY staff_read ON service_accounts FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'DEVELOPER'));
GRANT SELECT (id, name, scopes, created_by, created_at, renewed_at, revoked_at, revoked_by, last_used_at) ON service_accounts TO legarec_staff;
-- The account itself: its name and its scopes, nothing of the others.
CREATE POLICY service_self ON service_accounts FOR SELECT TO legarec_service USING (id = (SELECT app.actor_id()) AND revoked_at IS NULL);
GRANT SELECT (id, name, scopes, revoked_at) ON service_accounts TO legarec_service;
