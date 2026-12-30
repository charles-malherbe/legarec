-- Notifications on the phones of the team (24/12/2026): the address Firebase gives to the application of one phone, kept
-- with the session that phone opened. Closed from anywhere, that session is told nothing more; the line goes with it, two
-- days at most after it was last used (`app.purge_sign_ins`).

ALTER TYPE secret_name ADD VALUE 'FCM_SERVICE_ACCOUNT' AFTER 'SOCIETE_CONTACTS_API_KEY';

-- In the line of the session, as its cookie: it goes with it, and no role reads it.
ALTER TABLE user_sessions
  -- One phone, one session: signed in again, it leaves the former one.
  ADD COLUMN push_token_hash bytea UNIQUE CHECK (octet_length(push_token_hash) = 32),
  -- Encrypted by the API, bound to its session.
  ADD COLUMN push_token_cipher bytea CHECK (octet_length(push_token_cipher) BETWEEN 34 AND 8192),
  ADD COLUMN push_since timestamptz(3),
  ADD CONSTRAINT user_sessions_push_check CHECK (num_nulls(push_token_hash, push_token_cipher, push_since) IN (0, 3));
GRANT SELECT (push_token_hash, push_token_cipher, push_since), UPDATE (push_token_hash, push_token_cipher, push_since) ON user_sessions TO legarec_definer;

-- Told to a phone, once.
ALTER TABLE notifications ADD COLUMN pushed_at timestamptz(3);
CREATE INDEX notifications_to_push ON notifications (created_at) WHERE pushed_at IS NULL AND read_at IS NULL;
GRANT SELECT (pushed_at), UPDATE (pushed_at) ON notifications TO legarec_definer;
GRANT SELECT (kind, in_app) ON notification_preferences TO legarec_definer;
GRANT SELECT (quiet_hours) ON users TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- For one's own session alone, still open.
CREATE FUNCTION app.save_push_device(session uuid, hash bytea, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.user_sessions s WHERE s.id = session AND s.user_id = app.user_id() AND s.portal = 'STAFF' AND s.revoked_at IS NULL
  ) THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.user_sessions s SET push_token_hash = NULL, push_token_cipher = NULL, push_since = NULL WHERE s.push_token_hash = hash AND s.id <> session;
  UPDATE public.user_sessions s SET push_token_hash = hash, push_token_cipher = cipher, push_since = coalesce(s.push_since, now()) WHERE s.id = session;
END
$$;
CREATE FUNCTION app.remove_push_device(session uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.user_sessions s SET push_token_hash = NULL, push_token_cipher = NULL, push_since = NULL
  WHERE s.id = session AND s.user_id = app.user_id() AND app.staff_role() IS NOT NULL
$$;
-- For the worker alone: what is new and unread, taken once, for each phone whose session nobody closed. With « Ne pas
-- déranger » it waits for 8:00, a day at most; what happened before the phone was known is read in the application. Each one's
-- « Dans l’app » is followed; what the person did themselves is not told to them.
CREATE FUNCTION app.take_pushes() RETURNS TABLE (session_id uuid, token_cipher bytea, kinds text[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('push-notices', 0));
  RETURN QUERY
  WITH phones AS (
    SELECT s.user_id, s.id AS session_id, s.push_token_cipher AS token_cipher, s.push_since AS since
    FROM public.user_sessions s WHERE s.push_token_hash IS NOT NULL AND s.revoked_at IS NULL
  ), taken AS (
    UPDATE public.notifications n SET pushed_at = now() FROM public.users u
    WHERE u.id = n.user_id AND u.status = 'ACTIVE' AND u.role <> 'CREDITOR'
      AND n.pushed_at IS NULL AND n.read_at IS NULL AND n.created_at > now() - interval '1 day'
      AND NOT (n.kind::text = 'SUPPORT_ACTION' AND n.actor_id = n.user_id)
      AND (NOT u.quiet_hours OR extract(hour FROM now() AT TIME ZONE 'Europe/Paris') BETWEEN 8 AND 18)
      AND NOT EXISTS (
        SELECT 1 FROM public.notification_preferences p WHERE p.user_id = n.user_id AND NOT p.in_app
          AND p.kind = CASE
            WHEN n.kind::text IN ('PLAN_DECIDED', 'CREDITOR_ANSWERED') THEN 'creditor'
            WHEN n.kind::text IN ('SENDING_FAILED', 'EMAIL_BOUNCED', 'EMAIL_COMPLAINED', 'EMAIL_CHECK_INVALID') THEN 'failure' END)
      AND EXISTS (SELECT 1 FROM phones d WHERE d.user_id = n.user_id AND d.since <= n.created_at)
    RETURNING n.user_id, n.kind::text AS kind, n.created_at
  )
  SELECT d.session_id, d.token_cipher, array_agg(t.kind ORDER BY t.created_at)
  FROM taken t JOIN phones d ON d.user_id = t.user_id AND d.since <= t.created_at GROUP BY d.session_id, d.token_cipher;
END
$$;
-- The application was removed from that phone: Firebase no longer knows its address.
CREATE FUNCTION app.forget_push_device(session uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.user_sessions s SET push_token_hash = NULL, push_token_cipher = NULL, push_since = NULL WHERE s.id = session;
END
$$;
-- The key as the vault keeps it, encrypted: the worker alone calls Firebase.
CREATE FUNCTION app.fcm_key(OUT id uuid, OUT value_cipher bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name::text = 'FCM_SERVICE_ACCOUNT' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION app.save_push_device(uuid, bytea, bytea), app.remove_push_device(uuid), app.take_pushes(), app.forget_push_device(uuid), app.fcm_key() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.save_push_device(uuid, bytea, bytea), app.remove_push_device(uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.take_pushes(), app.forget_push_device(uuid), app.fcm_key() TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
