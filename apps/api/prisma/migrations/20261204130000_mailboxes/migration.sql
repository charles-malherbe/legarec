-- OVH MX Plan mailboxes of legarec.fr (lot R): Paramètres techniques › Boîtes e-mail. What the screen changes is written
-- here first, by the functions below, then applied at OVH by the worker (`mailbox-*` tasks), which says what OVH did.
-- No mailbox is ever deleted from the application; recouvrement@ only receives, and its password stays in the vault.

CREATE TYPE mailbox_kind AS ENUM ('MEMBER', 'FUNCTION', 'SHARED');
CREATE TYPE ovh_state AS ENUM ('PENDING', 'DONE', 'FAILED');

CREATE TABLE mailboxes (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  address citext NOT NULL UNIQUE CHECK (address ~ '^[a-z0-9]([a-z0-9.-]{0,30}[a-z0-9])?@legarec\.fr$'),
  kind mailbox_kind NOT NULL,
  holder_id uuid REFERENCES users (id),
  size_mb integer NOT NULL CHECK (size_mb > 0 AND size_mb <= 1000000),
  used_mb integer NOT NULL DEFAULT 0 CHECK (used_mb >= 0),
  -- Drawn by the API, encrypted under MAILBOX_SECRETS_KEY, bound to the line: read by the worker alone (SMTP, IMAP).
  password_cipher bytea,
  password_changed_at timestamptz(3),
  protected boolean NOT NULL GENERATED ALWAYS AS (address = 'recouvrement@legarec.fr') STORED,
  ovh_state ovh_state NOT NULL DEFAULT 'PENDING',
  created_by uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT mailboxes_shared CHECK ((kind = 'SHARED') = protected),
  -- Question 93: the password of recouvrement@ is COLLECTION_MAILBOX_PASSWORD, in the vault.
  CONSTRAINT mailboxes_protected_password CHECK (NOT protected OR password_cipher IS NULL),
  CONSTRAINT mailboxes_holder CHECK ((kind = 'MEMBER') = (holder_id IS NOT NULL))
);
CREATE UNIQUE INDEX mailboxes_holder_once ON mailboxes (holder_id) WHERE holder_id IS NOT NULL;

CREATE TABLE mailbox_redirections (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  mailbox_id uuid NOT NULL REFERENCES mailboxes (id),
  target citext NOT NULL CHECK (length(target) <= 254 AND target ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  -- Identifier given by OVH, once the redirection exists there.
  ovh_id text CHECK (ovh_id ~ '^[A-Za-z0-9._:-]{1,64}$'),
  ovh_state ovh_state NOT NULL DEFAULT 'PENDING',
  -- Kept until OVH has removed it: the worker then deletes the line.
  removing boolean NOT NULL DEFAULT false,
  created_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX mailbox_redirections_once ON mailbox_redirections (mailbox_id, target) WHERE NOT removing;

CREATE TABLE mailbox_auto_replies (
  mailbox_id uuid PRIMARY KEY REFERENCES mailboxes (id),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 2000),
  until date,
  ovh_state ovh_state NOT NULL DEFAULT 'PENDING',
  removing boolean NOT NULL DEFAULT false,
  updated_at timestamptz(3) NOT NULL DEFAULT now()
);

-- The shared mailbox exists already at OVH: it is here from the start (size of an MX Plan mailbox, corrected by OVH's).
INSERT INTO mailboxes (address, kind, size_mb, ovh_state) VALUES ('recouvrement@legarec.fr', 'SHARED', 5000, 'DONE');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, address, kind, holder_id, protected), INSERT (id, address, kind, holder_id, size_mb, password_cipher, password_changed_at, created_by, on_behalf_of_id),
  UPDATE (password_cipher, password_changed_at, ovh_state) ON mailboxes TO legarec_definer;
GRANT SELECT (id, mailbox_id, target, ovh_id, removing), INSERT (id, mailbox_id, target), UPDATE (target, ovh_state, removing) ON mailbox_redirections TO legarec_definer;
GRANT SELECT (mailbox_id, text, until, removing), INSERT (mailbox_id, text, until), UPDATE (text, until, ovh_state, removing, updated_at) ON mailbox_auto_replies TO legarec_definer;
GRANT SELECT (id, user_id, local, status), UPDATE (status, decided_by, decided_at) ON mailbox_requests TO legarec_definer;
GRANT SELECT (id, email, role, status) ON users TO legarec_definer;
GRANT SELECT (created_at) ON vault_secrets TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- By the Director, or the Developer under the technical delegation. With a holder, the address is that of their account.
CREATE FUNCTION app.create_mailbox(wanted_id uuid, local text, holder uuid, size integer, cipher bytea, request uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  wanted constant citext := (local || '@legarec.fr')::citext;
  account record;
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') OR wanted = 'recouvrement@legarec.fr' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF request IS NOT NULL THEN
    UPDATE public.mailbox_requests SET status = 'DONE', decided_by = app.user_id(), decided_at = now()
    WHERE id = request AND status = 'OPEN' AND user_id = holder AND mailbox_requests.local = create_mailbox.local;
    IF NOT FOUND THEN
      PERFORM app.refuse('LG409');
    END IF;
  END IF;
  IF holder IS NOT NULL THEN
    SELECT email, role, status INTO account FROM public.users WHERE id = holder;
    IF NOT FOUND OR account.role = 'CREDITOR' OR account.status = 'DISABLED' OR account.email <> wanted THEN
      PERFORM app.refuse('22023');
    END IF;
  END IF;
  INSERT INTO public.mailboxes (id, address, kind, holder_id, size_mb, password_cipher, password_changed_at, created_by, on_behalf_of_id)
  VALUES (wanted_id, wanted, CASE WHEN holder IS NULL THEN 'FUNCTION' ELSE 'MEMBER' END::mailbox_kind, holder, size, cipher, now(), app.user_id(), app.on_behalf_of())
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
CREATE FUNCTION app.refuse_mailbox_request(request uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailbox_requests SET status = 'CANCELLED', decided_by = app.user_id(), decided_at = now() WHERE id = request AND status = 'OPEN';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
CREATE FUNCTION app.renew_mailbox_password(target uuid, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailboxes SET password_cipher = cipher, password_changed_at = now(), ovh_state = 'PENDING' WHERE id = target AND NOT protected;
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
END
$$;
CREATE FUNCTION app.add_mailbox_redirection(wanted_id uuid, box uuid, destination citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.mailbox_redirections (id, mailbox_id, target) VALUES (wanted_id, box, destination) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
-- Only once OVH knows it: before, its identifier is unknown, and after its removal was asked, it is gone.
CREATE FUNCTION app.change_mailbox_redirection(target_id uuid, box uuid, destination citext) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailbox_redirections SET target = destination, ovh_state = 'PENDING'
  WHERE id = target_id AND mailbox_id = box AND ovh_id IS NOT NULL AND NOT removing;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;
CREATE FUNCTION app.remove_mailbox_redirection(target_id uuid, box uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailbox_redirections SET removing = true, ovh_state = 'PENDING' WHERE id = target_id AND mailbox_id = box AND NOT removing;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
-- recouvrement@ only receives: not even an automatic reply leaves it.
CREATE FUNCTION app.set_mailbox_auto_reply(box uuid, content text, last_day date) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') OR NOT EXISTS (SELECT 1 FROM public.mailboxes WHERE id = box AND NOT protected) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.mailbox_auto_replies (mailbox_id, text, until) VALUES (box, content, last_day)
  ON CONFLICT (mailbox_id) DO UPDATE SET text = excluded.text, until = excluded.until, ovh_state = 'PENDING', removing = false, updated_at = now();
END
$$;
CREATE FUNCTION app.remove_mailbox_auto_reply(box uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NOT app.acts_as_director('TECHNICAL') THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.mailbox_auto_replies SET removing = true, ovh_state = 'PENDING', updated_at = now() WHERE mailbox_id = box AND NOT removing;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;
-- The keys of OVH for the mailboxes, encrypted, to the worker alone (a function of its own: app.service_key keeps its list).
CREATE FUNCTION app.ovh_mail_keys() RETURNS TABLE (name text, id uuid, value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT DISTINCT ON (s.name) s.name::text, s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name IN ('OVH_API_APP_KEY', 'OVH_API_APP_SECRET', 'OVH_API_CONSUMER_KEY') AND s.status = 'VALID' AND s.value_cipher IS NOT NULL
  ORDER BY s.name, s.created_at DESC;
END
$$;
GRANT EXECUTE ON FUNCTION app.ovh_mail_keys() TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.create_mailbox(uuid, text, uuid, integer, bytea, uuid), app.refuse_mailbox_request(uuid), app.renew_mailbox_password(uuid, bytea),
  app.add_mailbox_redirection(uuid, uuid, citext), app.change_mailbox_redirection(uuid, uuid, citext), app.remove_mailbox_redirection(uuid, uuid),
  app.set_mailbox_auto_reply(uuid, text, date), app.remove_mailbox_auto_reply(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CALL app.secure('mailboxes');
CALL app.secure('mailbox_redirections');
CALL app.secure('mailbox_auto_replies');
CREATE POLICY definer_all ON mailboxes TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON mailbox_redirections TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON mailbox_auto_replies TO legarec_definer USING (true) WITH CHECK (true);
-- Paramètres techniques: the Director and the Developer read everything but the password.
CREATE POLICY staff_read ON mailboxes FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'DEVELOPER'));
CREATE POLICY staff_read ON mailbox_redirections FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'DEVELOPER'));
CREATE POLICY staff_read ON mailbox_auto_replies FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'DEVELOPER'));
GRANT SELECT (id, address, kind, holder_id, size_mb, used_mb, password_changed_at, protected, ovh_state, created_by, on_behalf_of_id, created_at) ON mailboxes TO legarec_staff;
GRANT SELECT (id, mailbox_id, target, ovh_state, removing, created_at) ON mailbox_redirections TO legarec_staff;
GRANT SELECT (mailbox_id, text, until, ovh_state, removing, updated_at) ON mailbox_auto_replies TO legarec_staff;
-- The worker applies at OVH what was asked, says what OVH did, and opens the password for SMTP and IMAP.
CREATE POLICY worker_all ON mailboxes TO legarec_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_all ON mailbox_redirections TO legarec_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_all ON mailbox_auto_replies TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, address, kind, holder_id, size_mb, password_cipher, protected, ovh_state), UPDATE (ovh_state, used_mb) ON mailboxes TO legarec_worker;
GRANT SELECT (id, mailbox_id, target, ovh_id, ovh_state, removing), UPDATE (ovh_id, ovh_state), DELETE ON mailbox_redirections TO legarec_worker;
GRANT SELECT (mailbox_id, text, until, ovh_state, removing), UPDATE (ovh_state), DELETE ON mailbox_auto_replies TO legarec_worker;
