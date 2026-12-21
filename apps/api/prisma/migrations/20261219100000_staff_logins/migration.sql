-- « Identifiant » of the sign-in to the espace (user request of 19/12/2026): each collaborator signs in with
-- « prénom.nom » and their password, without typing their address; the address stays, for the links, the notices and the
-- second factor, and still signs in. Lower case, without accents, a hyphen for a space or an apostrophe, [a-z0-9.-] only;
-- a figure after it for a homonym (jean.dupont2). Drawn by PostgreSQL when an account of the team is created, whoever
-- creates it; changed in « Équipe » by whoever administers the office (app.set_member_login). Never for a creditor.
-- Forgotten with the name when the account is anonymized: it is made of it.
ALTER TABLE users ADD COLUMN login citext;
ALTER TABLE users ADD CONSTRAINT users_login_key UNIQUE (login);
ALTER TABLE users ADD CONSTRAINT users_login_shape
  CHECK (login IS NULL OR (length(login::text) BETWEEN 3 AND 60 AND login::text ~ '^[a-z0-9]+([.-][a-z0-9]+)*$'));

GRANT SELECT (login) ON users TO legarec_staff;
GRANT SELECT (login), UPDATE (login) ON users TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- One part of a name, as an identifier writes it: « Jérôme » → jerome, « D'Arc » → d-arc, « J.-P. » → j-p.
CREATE FUNCTION app.login_part(name text) RETURNS text LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT trim(BOTH '-' FROM regexp_replace(regexp_replace(regexp_replace(lower(unaccent(coalesce(name, ''))), '[\s''’ʼ_.]+', '-', 'g'),
    '[^a-z0-9-]', '', 'g'), '-{2,}', '-', 'g'))
$$;

-- The first identifier free for that name, the account `holder` aside: prénom.nom, then prénom.nom2, prénom.nom3…
-- One account named at a time, so that two homonyms created together never get the same one.
CREATE FUNCTION app.free_login(first text, last text, holder uuid) RETURNS citext
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  base text := trim(BOTH '-' FROM left(coalesce(nullif(app.login_part(first), ''), 'compte'), 28)) || '.'
    || trim(BOTH '-' FROM left(coalesce(nullif(app.login_part(last), ''), 'compte'), 28));
  wanted text := base;
  figure integer := 1;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('users.login'));
  WHILE EXISTS (SELECT 1 FROM public.users u WHERE u.login = wanted::citext AND u.id IS DISTINCT FROM holder) LOOP
    figure := figure + 1;
    wanted := base || figure;
  END LOOP;
  RETURN wanted::citext;
END
$$;

-- Named when created (invitation, first Director, seed); forgotten when anonymized.
CREATE FUNCTION app.keep_login() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.login := app.free_login(NEW.first_name, NEW.last_name, NEW.id);
  ELSE
    NEW.login := NULL;
  END IF;
  RETURN NEW;
END
$$;

-- The account that may sign in to the espace with what was typed: its address, or the identifier of a collaborator.
-- Active, with a password, and an open portal, as app.account_of. Its address keys the counter of the failures, whatever
-- was typed: five tries in all, not five by way of signing in.
CREATE FUNCTION app.staff_account_of(wanted citext) RETURNS TABLE (id uuid, email citext)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.id, u.email FROM public.users u LEFT JOIN public.creditors c ON c.id = u.creditor_id
  WHERE (u.email = wanted OR (u.login = wanted AND u.role <> 'CREDITOR')) AND u.status = 'ACTIVE' AND u.password_hash IS NOT NULL
    AND (u.role <> 'CREDITOR' OR c.portal_enabled)
$$;

-- « Identifiant de connexion » changed in « Équipe »: the same rules as app.change_member (11/12/2026): whoever administers
-- the office; the Director's, the Director alone; one's own, a Director only; never a creditor. False: taken by another account.
CREATE FUNCTION app.set_member_login(target uuid, wanted citext) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  account record;
BEGIN
  SELECT id, role, anonymized_at INTO account FROM public.users WHERE id = target FOR UPDATE;
  IF NOT FOUND OR account.anonymized_at IS NOT NULL OR account.role = 'CREDITOR' THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.administers_office()
    OR (target = app.user_id() AND account.role <> 'DIRECTOR')
    OR (account.role = 'DIRECTOR' AND app.staff_role() <> 'DIRECTOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('users.login'));
  IF EXISTS (SELECT 1 FROM public.users u WHERE u.login = wanted AND u.id <> target) THEN
    RETURN false;
  END IF;
  UPDATE public.users SET login = wanted WHERE id = target;
  RETURN true;
END
$$;

REVOKE ALL ON FUNCTION app.login_part(text), app.free_login(text, text, uuid), app.keep_login(), app.staff_account_of(citext),
  app.set_member_login(uuid, citext) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.staff_account_of(citext) TO legarec_auth;
GRANT EXECUTE ON FUNCTION app.set_member_login(uuid, citext) TO legarec_staff;
-- The owner of the tables creates the triggers, and names the accounts already there below.
GRANT EXECUTE ON FUNCTION app.keep_login(), app.free_login(text, text, uuid) TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- The accounts already there, in the order they were created: the first of two homonyms keeps prénom.nom. Past the
-- policies for this migration alone, which writes every account; forced again below.
ALTER TABLE users NO FORCE ROW LEVEL SECURITY;
DO $$
DECLARE
  account record;
BEGIN
  FOR account IN SELECT id, first_name, last_name FROM users WHERE role <> 'CREDITOR' AND anonymized_at IS NULL ORDER BY created_at, id LOOP
    UPDATE users SET login = app.free_login(account.first_name, account.last_name, account.id) WHERE id = account.id;
  END LOOP;
END
$$;
ALTER TABLE users FORCE ROW LEVEL SECURITY;

CREATE TRIGGER users_login_insert BEFORE INSERT ON users FOR EACH ROW WHEN (NEW.role <> 'CREDITOR' AND NEW.login IS NULL) EXECUTE FUNCTION app.keep_login();
CREATE TRIGGER users_login_forget BEFORE UPDATE OF anonymized_at ON users FOR EACH ROW
  WHEN (NEW.anonymized_at IS NOT NULL AND OLD.anonymized_at IS NULL) EXECUTE FUNCTION app.keep_login();
