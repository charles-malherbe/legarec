-- Lock screen of the espace (request of the user, 12/12/2026): a collaborator who has chosen a code of four digits is no longer
-- signed out after thirty minutes without activity: the session is locked, and the code opens it again. It is never a proof of
-- identity: what matters most still asks for the password or the second factor. Twelve hours after the sign-in, the session
-- ends all the same. Without a code, nothing changes: signed out after thirty minutes.

ALTER TYPE attempt_scope ADD VALUE 'UNLOCK';

-- Set by « Verrouiller » or by the screen after thirty minutes; a session idle for longer is locked as well, whether the screen
-- said so or not (a closed laptop).
ALTER TABLE user_sessions ADD COLUMN locked_at timestamptz(3);

-- One code per account, hashed by Argon2id: read by the sign-in alone, one account at a time.
CREATE TABLE staff_unlock_codes (
  user_id uuid PRIMARY KEY REFERENCES users (id),
  code_hash text NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);
CALL app.secure('staff_unlock_codes');
CREATE POLICY definer_all ON staff_unlock_codes TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY subject_read ON staff_unlock_codes FOR SELECT TO legarec_auth USING (user_id = (SELECT app.subject()));
CREATE POLICY subject_add ON staff_unlock_codes FOR INSERT TO legarec_auth WITH CHECK (user_id = (SELECT app.proved_subject()));
CREATE POLICY subject_change ON staff_unlock_codes FOR UPDATE TO legarec_auth USING (user_id = (SELECT app.proved_subject())) WITH CHECK (user_id = (SELECT app.proved_subject()));
CREATE POLICY subject_remove ON staff_unlock_codes FOR DELETE TO legarec_auth USING (user_id = (SELECT app.proved_subject()));
GRANT SELECT (user_id, code_hash, created_at, updated_at), INSERT (user_id, code_hash), UPDATE (code_hash, updated_at), DELETE ON staff_unlock_codes TO legarec_auth;
GRANT SELECT (user_id), DELETE ON staff_unlock_codes TO legarec_definer;

GRANT SELECT (locked_at), UPDATE (locked_at) ON user_sessions TO legarec_auth;
GRANT SELECT (locked_at) ON user_sessions TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261128010000_recent_cases), with the code of the lock screen forgotten too.
CREATE OR REPLACE FUNCTION app.close_account(target uuid) RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.user_sessions SET revoked_at = now() WHERE user_id = target AND revoked_at IS NULL;
  UPDATE public.auth_tokens SET used_at = now() WHERE user_id = target AND used_at IS NULL;
  DELETE FROM public.user_devices WHERE user_id = target;
  DELETE FROM public.staff_unlock_codes WHERE user_id = target;
  UPDATE public.users SET recent_case_ids = '{}' WHERE id = target AND recent_case_ids <> '{}';
$$;

-- As before (migration 20261209130000_delegation_rights), and `locked`: a complete session of an account that has a code is
-- locked rather than closed after thirty minutes without activity, until the twelve hours are over. A locked session is not
-- kept alive by what it asks: only the code opens it again.
DROP FUNCTION app.resume_session(account_portal, text[], boolean);
CREATE FUNCTION app.resume_session(wanted account_portal, hashes text[], background boolean)
RETURNS TABLE (session_id uuid, user_id uuid, role user_role, creditor_id uuid, complete boolean, proved_at timestamptz, second_factor boolean, delegations text[], locked boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  known record;
  shut boolean;
BEGIN
  SELECT s.id, s.user_id, u.role, u.creditor_id, (NOT s.second_factor_needed OR s.second_factor_at IS NOT NULL) AS complete, s.proved_at, s.last_seen_at,
    s.locked_at, EXISTS (SELECT 1 FROM public.staff_unlock_codes k WHERE k.user_id = s.user_id) AS lockable INTO known
  FROM public.user_sessions s JOIN public.users u ON u.id = s.user_id LEFT JOIN public.creditors c ON c.id = u.creditor_id
  WHERE s.token_hash = ANY (app.digests(hashes)) AND s.portal = wanted AND s.revoked_at IS NULL AND s.expires_at > now()
    AND u.status = 'ACTIVE' AND (wanted = 'STAFF') = (u.role <> 'CREDITOR') AND (u.role <> 'CREDITOR' OR c.portal_enabled);
  IF NOT FOUND THEN
    RETURN;
  END IF;
  IF known.last_seen_at <= now() - interval '30 minutes' AND NOT (known.complete AND known.lockable) THEN
    RETURN;
  END IF;
  shut := known.complete AND (known.locked_at IS NOT NULL OR known.last_seen_at <= now() - interval '30 minutes');
  -- Once a minute is enough. The account, then its sessions: the same order as whatever closes them.
  IF known.complete AND NOT shut AND NOT background AND known.last_seen_at < now() - interval '1 minute' THEN
    UPDATE public.users u SET last_seen_at = now() WHERE u.id = known.user_id AND u.status = 'ACTIVE' AND u.role = known.role;
    IF NOT FOUND THEN
      RETURN;
    END IF;
    UPDATE public.user_sessions s SET last_seen_at = now() WHERE s.id = known.id AND s.revoked_at IS NULL;
    IF NOT FOUND THEN
      RETURN;
    END IF;
  END IF;
  RETURN QUERY SELECT known.id, known.user_id, known.role, known.creditor_id, known.complete, known.proved_at,
    EXISTS (SELECT 1 FROM public.second_factors f WHERE f.user_id = known.user_id AND f.confirmed_at IS NOT NULL), ARRAY(
    SELECT d.kind::text FROM public.delegations d
    WHERE d.withdrawn_at IS NULL AND d.delegate_role = known.role
      AND EXISTS (SELECT 1 FROM public.users director WHERE director.role = 'DIRECTOR' AND director.status = 'ACTIVE')
    ORDER BY 1), shut;
END
$$;
REVOKE ALL ON FUNCTION app.resume_session(account_portal, text[], boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.resume_session(account_portal, text[], boolean) TO legarec_auth;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
