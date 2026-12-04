-- Messages of the team (lot R, second part): what reaches the mailboxes of legarec.fr, read by IMAP, and what a
-- collaborator writes, sent by the SMTP of their own OVH mailbox with a copy in their sent items. Never through Resend.
-- A conversation belongs to a case when its address is a contact of the case; without a case, only the holder of the
-- mailbox reads it (the manager for recouvrement@). The SMS (third part) will use the same two tables.

CREATE TYPE conversation_kind AS ENUM ('EMAIL', 'SMS');
CREATE TYPE email_category AS ENUM ('PAYMENT_PLAN', 'DISPUTE', 'PAYMENT', 'PROMISE', 'BOUNCE', 'OTHER');
CREATE TYPE exchange_direction AS ENUM ('IN', 'OUT');
CREATE TYPE exchange_state AS ENUM ('RECEIVED', 'QUEUED', 'SENT', 'FAILED');
CREATE TYPE template_use AS ENUM ('NEW', 'REPLY', 'BOTH');

-- Where the reading of each mailbox stopped (IMAP UIDVALIDITY and last UID).
ALTER TABLE mailboxes ADD COLUMN imap_uidvalidity bigint, ADD COLUMN imap_last_uid bigint, ADD COLUMN last_synced_at timestamptz(3);

CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  kind conversation_kind NOT NULL,
  case_id uuid,
  creditor_id uuid,
  mailbox_id uuid REFERENCES mailboxes (id),
  -- The address (or the number) of the other side, and the name it gave.
  counterpart citext NOT NULL CHECK (length(counterpart) BETWEEN 3 AND 254),
  counterpart_name text NOT NULL CHECK (length(counterpart_name) <= 200),
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 300),
  category email_category NOT NULL DEFAULT 'OTHER',
  recategorized boolean NOT NULL DEFAULT false,
  unread boolean NOT NULL DEFAULT true,
  archived_at timestamptz(3),
  last_message_at timestamptz(3) NOT NULL DEFAULT now(),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT conversations_case_fkey FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT conversations_case_check CHECK (case_id IS NULL OR creditor_id IS NOT NULL),
  CONSTRAINT conversations_mailbox_check CHECK (kind <> 'EMAIL' OR mailbox_id IS NOT NULL)
);
CREATE INDEX conversations_case ON conversations (case_id, last_message_at DESC);
CREATE INDEX conversations_mailbox ON conversations (mailbox_id, last_message_at DESC);

CREATE TABLE exchanges (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  conversation_id uuid NOT NULL REFERENCES conversations (id),
  case_id uuid,
  creditor_id uuid,
  channel conversation_kind NOT NULL,
  direction exchange_direction NOT NULL,
  state exchange_state NOT NULL,
  author_id uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  -- Received in, or sent from.
  mailbox_id uuid REFERENCES mailboxes (id),
  counterpart citext NOT NULL CHECK (length(counterpart) BETWEEN 3 AND 254),
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 300),
  text text NOT NULL CHECK (length(text) <= 100000),
  message_id text CHECK (length(message_id) <= 998),
  in_reply_to text CHECK (length(in_reply_to) <= 998),
  imap_uid bigint,
  attachment_name text CHECK (length(attachment_name) <= 255),
  error_code text CHECK (error_code ~ '^[A-Z_]{1,40}$'),
  occurred_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT exchanges_case_fkey FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT exchanges_case_check CHECK (case_id IS NULL OR creditor_id IS NOT NULL),
  CONSTRAINT exchanges_direction_check CHECK ((direction = 'IN') = (state = 'RECEIVED')),
  CONSTRAINT exchanges_author_check CHECK (direction = 'IN' OR author_id IS NOT NULL)
);
CREATE UNIQUE INDEX exchanges_message ON exchanges (mailbox_id, message_id) WHERE message_id IS NOT NULL;
CREATE INDEX exchanges_conversation ON exchanges (conversation_id, occurred_at);
CREATE INDEX exchanges_case ON exchanges (case_id, occurred_at DESC);
-- The hourly quota of each mailbox.
CREATE INDEX exchanges_sent ON exchanges (mailbox_id, occurred_at) WHERE direction = 'OUT';

-- Drafts belong to their author only.
CREATE TABLE email_drafts (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  author_id uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  to_address text NOT NULL DEFAULT '' CHECK (length(to_address) <= 254),
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 150),
  text text NOT NULL DEFAULT '' CHECK (length(text) <= 20000),
  case_id uuid,
  creditor_id uuid,
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT email_drafts_case_fkey FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  CONSTRAINT email_drafts_case_check CHECK (case_id IS NULL OR creditor_id IS NOT NULL)
);
CREATE INDEX email_drafts_author ON email_drafts (author_id, updated_at DESC);

-- Texts of the firm, offered when writing (those of the validated mock-up).
CREATE TABLE message_templates (
  id text PRIMARY KEY CHECK (id ~ '^[a-z]{1,30}$'),
  use template_use NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  subject text NOT NULL CHECK (length(subject) <= 150),
  text text NOT NULL CHECK (length(text) <= 20000),
  position integer NOT NULL UNIQUE
);
INSERT INTO message_templates (id, use, name, subject, text, position) VALUES
  ('amiable', 'NEW', 'Relance amiable n°1', 'Votre dossier',
   E'Bonjour,\n\nSauf erreur de notre part, votre dossier présente toujours un solde impayé. Les moyens de paiement, virement ou chèque, sont indiqués dans votre espace débiteur.', 1),
  ('promesse', 'NEW', 'Confirmation de promesse', 'Confirmation de votre engagement',
   E'Bonjour,\n\nNous avons bien noté votre engagement de paiement. Merci d’indiquer la référence de votre dossier sur votre virement ou au dos de votre chèque.', 2),
  ('echeancier', 'BOTH', 'Proposition d’échéancier', 'Proposition d’échéancier',
   E'Bonjour,\n\nComme convenu, nous vous proposons un règlement en plusieurs mensualités. Vous pouvez consulter et signer la proposition dans votre espace débiteur.', 3),
  ('paiement', 'REPLY', 'Accusé de réception paiement', 'Votre paiement',
   E'Bonjour,\n\nNous accusons réception de votre message. Votre paiement est en cours de vérification ; une quittance vous sera remise dès qu’il sera définitif.', 4),
  ('contestation', 'REPLY', 'Réponse à contestation', 'Votre contestation',
   E'Bonjour,\n\nNous avons bien reçu votre contestation. Elle est examinée avec notre client ; les relances sont suspendues pendant cet examen.', 5),
  ('ferme', 'REPLY', 'Relance ferme', 'Votre dossier',
   E'Bonjour,\n\nMalgré nos précédents échanges, votre dossier présente toujours un solde impayé. Nous vous remercions de procéder au règlement, par virement ou par chèque, ou de nous proposer un échéancier.', 6);

CALL app.secure('conversations');
CALL app.secure('exchanges');
CALL app.secure('email_drafts');
CALL app.secure('message_templates');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (password_cipher, ovh_state, last_synced_at) ON mailboxes TO legarec_definer;
GRANT SELECT (id, creditor_id, officer_id, closed_on, anonymized_at) ON cases TO legarec_definer;
GRANT SELECT (case_id, kind, value_normalized, invalidated_at) ON case_contacts TO legarec_definer;
GRANT SELECT (id, kind, case_id, creditor_id, mailbox_id, counterpart, subject) ON conversations TO legarec_definer;
GRANT INSERT (id, kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject, unread) ON conversations TO legarec_definer;
GRANT UPDATE (last_message_at) ON conversations TO legarec_definer;
GRANT SELECT (id, conversation_id, mailbox_id, direction, state, message_id, occurred_at) ON exchanges TO legarec_definer;
GRANT INSERT (id, conversation_id, case_id, creditor_id, channel, direction, state, author_id, on_behalf_of_id, mailbox_id, counterpart, subject, text, in_reply_to)
  ON exchanges TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The mailbox is that of whoever asks, or recouvrement@ for the manager: what a conversation without a case shows.
CREATE FUNCTION app.handles_mailbox(box uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce((SELECT m.holder_id = app.user_id() OR (m.protected AND app.staff_role() = 'COLLECTION_MANAGER') FROM public.mailboxes m WHERE m.id = box), false)
$$;

-- A message of whoever asks, from their own mailbox, queued for the worker. A reply goes to the other side of the
-- conversation; a new message to a contact of its case, or to an address no case knows, or to that of a case the author
-- acts on. Answers the exchange, or a refusal: NO_MAILBOX (none, not ready at OVH), QUOTA (hourly quota of MX Plan).
CREATE FUNCTION app.queue_staff_email(target_case uuid, recipient citext, title text, body text, thread uuid)
RETURNS TABLE (exchange uuid, refusal text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  box uuid;
  found_case uuid;
  found_creditor uuid;
  conversation uuid;
  answered text;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR length(body) > 100000 OR length(title) > 300 THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT m.id INTO box FROM public.mailboxes m
  WHERE m.holder_id = me AND NOT m.protected AND m.ovh_state = 'DONE' AND m.password_cipher IS NOT NULL;
  IF box IS NULL THEN
    RETURN QUERY SELECT NULL::uuid, 'NO_MAILBOX'::text;
    RETURN;
  END IF;
  IF thread IS NOT NULL THEN
    SELECT c.id, c.case_id, c.creditor_id, c.counterpart INTO conversation, found_case, found_creditor, recipient
    FROM public.conversations c WHERE c.id = thread AND c.kind = 'EMAIL';
    IF conversation IS NULL THEN
      PERFORM app.refuse('LG404');
    END IF;
    IF found_case IS NULL AND NOT app.handles_mailbox((SELECT c.mailbox_id FROM public.conversations c WHERE c.id = thread)) THEN
      PERFORM app.refuse('42501');
    END IF;
    SELECT e.message_id INTO answered FROM public.exchanges e
    WHERE e.conversation_id = conversation AND e.direction = 'IN' AND e.message_id IS NOT NULL ORDER BY e.occurred_at DESC LIMIT 1;
  ELSIF target_case IS NOT NULL THEN
    found_case := target_case;
    -- From a case, only to the contacts recorded on it: never to a third party.
    IF NOT EXISTS (SELECT 1 FROM public.case_contacts k WHERE k.case_id = target_case AND k.kind = 'EMAIL' AND k.invalidated_at IS NULL
        AND k.value_normalized = lower(recipient::text)) THEN
      PERFORM app.refuse('22023');
    END IF;
  ELSE
    -- Outside a case, an address of a debtor still belongs to their case: one the author acts on, or none.
    SELECT k.case_id INTO found_case FROM public.case_contacts k JOIN public.cases c ON c.id = k.case_id
    WHERE k.kind = 'EMAIL' AND k.value_normalized = lower(recipient::text) AND c.anonymized_at IS NULL
    ORDER BY app.can_act_on_case(c.officer_id) DESC, c.closed_on IS NULL DESC, c.id LIMIT 1;
  END IF;
  IF found_case IS NOT NULL THEN
    SELECT c.creditor_id INTO found_creditor FROM public.cases c WHERE c.id = found_case AND app.can_act_on_case(c.officer_id);
    IF found_creditor IS NULL THEN
      PERFORM app.refuse('42501');
    END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('mailbox-quota:' || box::text, 0));
  IF (SELECT count(*) FROM public.exchanges e WHERE e.mailbox_id = box AND e.direction = 'OUT' AND e.state <> 'FAILED'
      AND e.occurred_at > now() - interval '1 hour') >= 180 THEN
    RETURN QUERY SELECT NULL::uuid, 'QUOTA'::text;
    RETURN;
  END IF;
  IF conversation IS NULL THEN
    -- A new message opens its conversation, shown once the other side answers.
    conversation := app.uuid_v7();
    INSERT INTO public.conversations (id, kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject, unread)
    VALUES (conversation, 'EMAIL', found_case, found_creditor, box, recipient, '', title, false);
  ELSE
    UPDATE public.conversations SET last_message_at = now() WHERE id = conversation;
  END IF;
  made := app.uuid_v7();
  INSERT INTO public.exchanges (id, conversation_id, case_id, creditor_id, channel, direction, state, author_id, on_behalf_of_id, mailbox_id, counterpart,
    subject, text, in_reply_to)
  VALUES (made, conversation, found_case, found_creditor, 'EMAIL', 'OUT', 'QUEUED', me, app.on_behalf_of(), box, recipient, title, body, answered);
  RETURN QUERY SELECT made, NULL::text;
END
$$;
-- The password of recouvrement@, typed in Secrets (question 93): for the reading of its mailbox by the worker alone.
CREATE FUNCTION app.collection_mailbox_password() RETURNS TABLE (id uuid, value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.id, s.value_cipher FROM public.vault_secrets s
  WHERE s.name = 'COLLECTION_MAILBOX_PASSWORD' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL ORDER BY s.created_at DESC LIMIT 1;
END
$$;
GRANT EXECUTE ON FUNCTION app.collection_mailbox_password() TO legarec_worker;
-- The mailbox of whoever asks, as the messaging screen shows it: its address, what left from it this hour, its last reading.
CREATE FUNCTION app.my_mailbox() RETURNS TABLE (address text, ready boolean, sent_this_hour integer, synced_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT m.address::text, m.ovh_state = 'DONE' AND m.password_cipher IS NOT NULL,
    (SELECT count(*)::integer FROM public.exchanges e WHERE e.mailbox_id = m.id AND e.direction = 'OUT' AND e.state <> 'FAILED'
      AND e.occurred_at > now() - interval '1 hour'),
    m.last_synced_at
  FROM public.mailboxes m WHERE m.holder_id = app.user_id() AND app.actor_kind() = 'STAFF'
$$;
GRANT EXECUTE ON FUNCTION app.handles_mailbox(uuid), app.queue_staff_email(uuid, citext, text, text, uuid), app.my_mailbox() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CREATE POLICY definer_all ON conversations TO legarec_definer USING (true) WITH CHECK (true);
CREATE POLICY definer_all ON exchanges TO legarec_definer USING (true) WITH CHECK (true);

-- The team: through the cases each one reads, and acts on; without a case, the holder of the mailbox.
CREATE POLICY staff_read ON conversations FOR SELECT TO legarec_staff
  USING (case_id IN (SELECT c.id FROM public.cases c) OR (case_id IS NULL AND app.handles_mailbox(mailbox_id)));
CREATE POLICY staff_update ON conversations FOR UPDATE TO legarec_staff
  USING (case_id IN (SELECT c.id FROM public.cases c WHERE app.can_act_on_case(c.officer_id)) OR (case_id IS NULL AND app.handles_mailbox(mailbox_id)))
  WITH CHECK (case_id IN (SELECT c.id FROM public.cases c WHERE app.can_act_on_case(c.officer_id)) OR (case_id IS NULL AND app.handles_mailbox(mailbox_id)));
CREATE POLICY staff_read ON exchanges FOR SELECT TO legarec_staff
  USING (case_id IN (SELECT c.id FROM public.cases c) OR (case_id IS NULL AND app.handles_mailbox(mailbox_id)));
GRANT SELECT (id, kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject, category, recategorized, unread, archived_at, last_message_at, created_at)
  ON conversations TO legarec_staff;
GRANT UPDATE (category, recategorized, unread, archived_at) ON conversations TO legarec_staff;
GRANT SELECT (id, conversation_id, case_id, creditor_id, channel, direction, state, author_id, on_behalf_of_id, mailbox_id, counterpart, subject, text,
  attachment_name, error_code, occurred_at) ON exchanges TO legarec_staff;

CREATE POLICY staff_own ON email_drafts TO legarec_staff USING (author_id = app.user_id()) WITH CHECK (author_id = app.user_id());
GRANT SELECT (id, author_id, to_address, subject, text, case_id, creditor_id, updated_at), INSERT (id, to_address, subject, text, case_id, creditor_id),
  UPDATE (to_address, subject, text, case_id, creditor_id, updated_at), DELETE ON email_drafts TO legarec_staff;

CREATE POLICY staff_read ON message_templates FOR SELECT TO legarec_staff USING (true);
GRANT SELECT (id, use, name, subject, text, position) ON message_templates TO legarec_staff;

-- The worker reads the mailboxes, writes what arrived, and says what became of what left.
CREATE POLICY worker_all ON conversations TO legarec_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_all ON exchanges TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject, category, unread, archived_at, last_message_at),
  INSERT (id, kind, case_id, creditor_id, mailbox_id, counterpart, counterpart_name, subject, category, unread, last_message_at),
  UPDATE (unread, archived_at, last_message_at) ON conversations TO legarec_worker;
GRANT SELECT (id, conversation_id, case_id, creditor_id, direction, state, author_id, mailbox_id, counterpart, subject, text, message_id, in_reply_to),
  INSERT (id, conversation_id, case_id, creditor_id, channel, direction, state, mailbox_id, counterpart, subject, text, message_id, in_reply_to, imap_uid,
    attachment_name, occurred_at),
  UPDATE (state, message_id, error_code) ON exchanges TO legarec_worker;
GRANT SELECT (address, password_changed_at, imap_uidvalidity, imap_last_uid), UPDATE (imap_uidvalidity, imap_last_uid, last_synced_at) ON mailboxes TO legarec_worker;
GRANT SELECT (extension) ON users TO legarec_worker;
GRANT SELECT (invalidated_at) ON case_contacts TO legarec_worker;

-- Retention: what a case holds about its debtor goes with it, once anonymized (app.forget_case() marks it). A trigger
-- rather than a new version of app.forget_case(): the forgetter's rights on these tables, nothing more.
CREATE FUNCTION app.forget_case_messages() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.exchanges WHERE case_id = NEW.id;
  DELETE FROM public.conversations WHERE case_id = NEW.id;
  DELETE FROM public.email_drafts WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_messages AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_case_messages();
CREATE POLICY forgetter_all ON conversations TO legarec_forgetter USING (true) WITH CHECK (true);
CREATE POLICY forgetter_all ON exchanges TO legarec_forgetter USING (true) WITH CHECK (true);
CREATE POLICY forgetter_all ON email_drafts TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON conversations, exchanges, email_drafts TO legarec_forgetter;
-- Nothing is added to, nor changed on, a case once forgotten.
CREATE POLICY case_not_forgotten_add ON conversations AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON conversations AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_add ON exchanges AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON exchanges AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_add ON email_drafts AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (case_id IS NULL OR app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON email_drafts AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (case_id IS NULL OR app.case_writable(case_id));
