-- Claude connected by MCP (21/12/2026): a member of the team reads, from Claude, what they read in the Espace, with a
-- personal token. Drawn by the API, shown once, only its keyed digest kept; 90 days at most, revoked by its holder (or by
-- the Director), and refused by `app.resume_personal_token` while « Accès de Claude (MCP) » is off in Paramètres
-- techniques › Intégrations et API. The token opens the read-only `/assistant` routes alone: never a session.

CREATE TABLE personal_tokens (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  user_id uuid NOT NULL REFERENCES users (id),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name = btrim(name)),
  token_hash bytea UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  expires_at timestamptz(3) NOT NULL,
  revoked_at timestamptz(3),
  revoked_by uuid REFERENCES users (id),
  last_used_at timestamptz(3),
  CONSTRAINT personal_tokens_life CHECK (expires_at > created_at AND expires_at <= created_at + interval '90 days'),
  -- A revoked token keeps no digest: nothing could ever open it again.
  CONSTRAINT personal_tokens_revoked CHECK ((revoked_at IS NULL) = (token_hash IS NOT NULL) AND (revoked_at IS NULL) = (revoked_by IS NULL))
);
CREATE INDEX personal_tokens_user ON personal_tokens (user_id) WHERE revoked_at IS NULL;
CALL app.secure('personal_tokens');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, user_id, name, token_hash, created_at, expires_at, revoked_at, last_used_at), INSERT (id, user_id, name, token_hash, expires_at),
  UPDATE (token_hash, revoked_at, revoked_by, last_used_at) ON personal_tokens TO legarec_definer;
GRANT SELECT (id, role, status) ON users TO legarec_definer;
GRANT SELECT (key, value) ON settings TO legarec_definer;
CREATE POLICY definer_all ON personal_tokens TO legarec_definer USING (true) WITH CHECK (true);
SET LOCAL ROLE legarec_definer;

-- Whoever is of the team, for themselves; five live tokens at most, one per computer.
CREATE FUNCTION app.create_personal_token(wanted_id uuid, wanted_name text, digest bytea) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  until timestamptz := now() + interval '90 days';
BEGIN
  IF app.staff_role() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  IF (SELECT count(*) FROM public.personal_tokens t WHERE t.user_id = app.user_id() AND t.revoked_at IS NULL AND t.expires_at > now()) >= 5 THEN
    PERFORM app.refuse('LG409');
  END IF;
  INSERT INTO public.personal_tokens (id, user_id, name, token_hash, expires_at) VALUES (wanted_id, app.user_id(), wanted_name, digest, until);
  RETURN until;
END
$$;
-- At once: its holder, or a Director (a computer lost, a departure).
CREATE FUNCTION app.revoke_personal_token(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.personal_tokens SET token_hash = NULL, revoked_at = now(), revoked_by = app.user_id()
  WHERE id = target AND revoked_at IS NULL AND (user_id = app.user_id() OR app.staff_role() IN ('DIRECTOR', 'DEVELOPER'));
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
-- For the authentication of `/assistant` alone: the active member of the team whose live token has one of these digests,
-- while the firm keeps the access open. Its last use is written once a minute at most.
CREATE FUNCTION app.resume_personal_token(hashes text[]) RETURNS TABLE (user_id uuid, role user_role, delegations text[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'ANONYMOUS' OR cardinality(hashes) > 4 THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT coalesce((SELECT s.value = 'true'::jsonb FROM public.settings s WHERE s.key = 'technical.integrations.claude'), false) THEN
    RETURN;
  END IF;
  SELECT t.id, t.user_id, u.role, t.last_used_at INTO known FROM public.personal_tokens t JOIN public.users u ON u.id = t.user_id
  WHERE t.token_hash = ANY (app.digests(hashes)) AND t.revoked_at IS NULL AND t.expires_at > now() AND u.status = 'ACTIVE' AND u.role <> 'CREDITOR';
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF known.last_used_at IS NULL OR known.last_used_at < now() - interval '1 minute' THEN
    UPDATE public.personal_tokens t SET last_used_at = now() WHERE t.id = known.id AND t.revoked_at IS NULL;
  END IF;
  RETURN QUERY SELECT known.user_id, known.role, ARRAY(
    SELECT d.kind::text FROM public.delegations d
    WHERE d.withdrawn_at IS NULL AND d.delegate_role = known.role
      AND EXISTS (SELECT 1 FROM public.users director WHERE director.role = 'DIRECTOR' AND director.status = 'ACTIVE')
    ORDER BY 1);
END
$$;
REVOKE ALL ON FUNCTION app.create_personal_token(uuid, text, bytea), app.revoke_personal_token(uuid), app.resume_personal_token(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.create_personal_token(uuid, text, bytea), app.revoke_personal_token(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.resume_personal_token(text[]) TO legarec_auth;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Mon compte: one's own tokens, everything but the digest; the Director and the Developer see all of them.
CREATE POLICY staff_read ON personal_tokens FOR SELECT TO legarec_staff
  USING (user_id = (SELECT app.user_id()) OR (SELECT app.staff_role()) IN ('DIRECTOR', 'DEVELOPER'));
GRANT SELECT (id, user_id, name, created_at, expires_at, revoked_at, revoked_by, last_used_at) ON personal_tokens TO legarec_staff;
