-- API keys (26/12/2026): a tool of the firm reads Legarec through the `/open` routes, described at /docs. Made and revoked in
-- Paramètres techniques › Intégrations et API by the Director or the Developer. Drawn by the API, shown once: only its keyed
-- digest is kept here, erased at the revocation; one year at most. A key reads what whoever made it reads, and stops with
-- their account or their role: never a session, never a change.

CREATE TABLE api_keys (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
  token_hash bytea UNIQUE CHECK (octet_length(token_hash) = 32),
  created_by uuid NOT NULL REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  expires_at timestamptz(3) NOT NULL,
  revoked_at timestamptz(3),
  revoked_by uuid REFERENCES users (id),
  last_used_at timestamptz(3),
  CONSTRAINT api_keys_life CHECK (expires_at > created_at AND expires_at <= created_at + interval '366 days'),
  -- A revoked key keeps no digest: nothing could ever open it again.
  CONSTRAINT api_keys_revoked CHECK ((revoked_at IS NULL) = (token_hash IS NOT NULL) AND (revoked_at IS NULL) = (revoked_by IS NULL))
);
-- Two keys not revoked never share a name: the screen and the audit tell them apart by it.
CREATE UNIQUE INDEX api_keys_live_name ON api_keys (name) WHERE revoked_at IS NULL;
CALL app.secure('api_keys');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, name, token_hash, created_by, expires_at, revoked_at, last_used_at), INSERT (id, name, token_hash, created_by, expires_at),
  UPDATE (token_hash, revoked_at, revoked_by, last_used_at) ON api_keys TO legarec_definer;
CREATE POLICY definer_all ON api_keys TO legarec_definer USING (true) WITH CHECK (true);
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.create_api_key(wanted_id uuid, wanted_name text, digest bytea, days integer) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  until timestamptz := now() + make_interval(days => days);
BEGIN
  -- The Developer answers as the Director here (19/12/2026).
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' OR days NOT IN (90, 180, 365) THEN
    PERFORM app.refuse('42501');
  END IF;
  -- One at a time: two requests together would pass the ceiling.
  PERFORM pg_advisory_xact_lock(hashtextextended('app.create_api_key', 0));
  IF (SELECT count(*) FROM public.api_keys k WHERE k.revoked_at IS NULL AND k.expires_at > now()) >= 10 THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.api_keys (id, name, token_hash, created_by, expires_at) VALUES (wanted_id, wanted_name, digest, app.user_id(), until);
  RETURN until;
END
$$;
-- At once, by any Director or Developer: a key that leaked must stop now.
CREATE FUNCTION app.revoke_api_key(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS DISTINCT FROM 'DIRECTOR' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.api_keys SET token_hash = NULL, revoked_at = now(), revoked_by = app.user_id() WHERE id = target AND revoked_at IS NULL;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
-- For the sign-in of `/open` alone: the live key that has one of these digests, while whoever made it is still an active
-- Director or Developer. Its last use is written once a minute at most.
CREATE FUNCTION app.resume_api_key(hashes text[]) RETURNS TABLE (key_id uuid, user_id uuid, role user_role)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'ANONYMOUS' OR cardinality(hashes) > 4 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT k.id, k.created_by, k.last_used_at, u.role INTO known FROM public.api_keys k JOIN public.users u ON u.id = k.created_by
  WHERE k.token_hash = ANY (app.digests(hashes)) AND k.revoked_at IS NULL AND k.expires_at > now()
    AND u.status = 'ACTIVE' AND u.role IN ('DIRECTOR', 'DEVELOPER');
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF known.last_used_at IS NULL OR known.last_used_at < now() - interval '1 minute' THEN
    UPDATE public.api_keys k SET last_used_at = now() WHERE k.id = known.id AND k.revoked_at IS NULL;
  END IF;
  RETURN QUERY SELECT known.id, known.created_by, known.role;
END
$$;
REVOKE ALL ON FUNCTION app.create_api_key(uuid, text, bytea, integer), app.revoke_api_key(uuid), app.resume_api_key(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.create_api_key(uuid, text, bytea, integer), app.revoke_api_key(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.resume_api_key(text[]) TO legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The list of Intégrations et API: everything but the digest, for the Director and the Developer.
CREATE POLICY staff_read ON api_keys FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) = 'DIRECTOR');
GRANT SELECT (id, name, created_by, created_at, expires_at, revoked_at, revoked_by, last_used_at) ON api_keys TO legarec_staff;
