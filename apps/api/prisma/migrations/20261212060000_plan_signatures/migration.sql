-- « Signer l'échéancier » (12/12/2026, question 449): the debtor signs the plan proposed on its case with a one-time code of
-- six digits, received by SMS or by e-mail at a contact the case already knows. Each signature is kept in an append-only
-- table with its facts (name typed, date to the millisecond, address, browser, channel of the code, text of the consent,
-- fingerprint of the PDF read), sealed by the API with the internal key PLAN_SEAL_KEY. The former acceptance stays readable
-- as it was (`accepted_at`, `accepted_ip`); no debtor accepts any more without signing.

-- ---------------------------------------------------------------- PLAN_SEAL_KEY is an internal key
-- The generated column `kind` names the internal keys: rebuilt with the new one, as the migration 20261205170000 did.
ALTER TABLE vault_secrets DROP CONSTRAINT vault_secrets_internal;
ALTER TABLE vault_secrets DROP COLUMN kind;
ALTER TABLE vault_secrets ADD COLUMN kind secret_kind NOT NULL GENERATED ALWAYS AS (
  CASE WHEN name IN ('MAILBOX_SECRETS_KEY', 'ACCESS_CODE_KEY', 'LOOKUP_KEY', 'PLAN_SEAL_KEY') THEN 'INTERNAL'::secret_kind ELSE 'SERVICE'::secret_kind END) STORED;
ALTER TABLE vault_secrets ADD CONSTRAINT vault_secrets_internal CHECK (kind = 'SERVICE' OR status = 'VALID');
GRANT SELECT (kind) ON vault_secrets TO legarec_definer, legarec_staff;

-- ---------------------------------------------------------------- Tables

-- One code asked by the debtor, for the plan it reads: drawn by the worker when it leaves (never by the request, never in a
-- task), kept as a keyed digest only. Ten minutes, one use, closed at the fifth wrong try or by the next code asked.
CREATE TABLE plan_signature_codes (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  plan_id uuid NOT NULL,
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  contact_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('SMS', 'EMAIL')),
  destination_masked text NOT NULL CHECK (length(destination_masked) BETWEEN 1 AND 80),
  code_hmac bytea CHECK (octet_length(code_hmac) = 32),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  expires_at timestamptz(3) NOT NULL,
  sent_at timestamptz(3),
  verified_at timestamptz(3),
  used_at timestamptz(3),
  closed_at timestamptz(3),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (plan_id, case_id) REFERENCES payment_plans (id, case_id),
  FOREIGN KEY (contact_id, case_id) REFERENCES case_contacts (id, case_id)
);
CREATE INDEX plan_signature_codes_plan ON plan_signature_codes (plan_id, created_at DESC);

-- The signature itself, append-only: nothing changes once written but its seal, set once in the transaction that wrote it,
-- and the signed PDF, set once by the worker. Gone only with the case, when it is anonymized.
CREATE TABLE plan_signatures (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  plan_id uuid NOT NULL UNIQUE,
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  signer_name text NOT NULL CHECK (length(btrim(signer_name)) BETWEEN 2 AND 120),
  -- The clock of the server at the moment of the signature, to the millisecond: the time sealed is the time read back.
  signed_at timestamptz(3) NOT NULL DEFAULT clock_timestamp(),
  ip inet,
  user_agent text NOT NULL CHECK (length(user_agent) <= 300),
  code_channel text NOT NULL CHECK (code_channel IN ('SMS', 'EMAIL')),
  code_destination_masked text NOT NULL CHECK (length(code_destination_masked) BETWEEN 1 AND 80),
  consent_text text NOT NULL CHECK (length(consent_text) BETWEEN 1 AND 500),
  consent_version text NOT NULL CHECK (consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  document_id uuid NOT NULL,
  document_sha256 text NOT NULL CHECK (document_sha256 ~ '^[0-9a-f]{64}$'),
  seal bytea CHECK (octet_length(seal) = 32),
  signed_document_id uuid,
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (plan_id, case_id) REFERENCES payment_plans (id, case_id),
  FOREIGN KEY (document_id, case_id) REFERENCES documents (id, case_id),
  FOREIGN KEY (signed_document_id, case_id) REFERENCES documents (id, case_id)
);
CREATE INDEX plan_signatures_case ON plan_signatures (case_id);

-- The notice of a signature, about one case.
DO $$
DECLARE
  allowed text;
BEGIN
  SELECT string_agg(quote_literal(kinds.kind), ', ' ORDER BY kinds.kind) INTO allowed
  FROM (
    SELECT m.parts[1] AS kind
    FROM pg_constraint c CROSS JOIN LATERAL regexp_matches(pg_get_constraintdef(c.oid), '''([A-Z][A-Z_]*)''', 'g') AS m(parts)
    WHERE c.conrelid = 'public.notifications'::regclass AND c.conname = 'notifications_case'
    UNION
    SELECT 'PLAN_SIGNED'
  ) kinds;
  EXECUTE 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case CHECK '
    || '(case_id IS NULL OR (creditor_id IS NOT NULL AND kind::text IN (' || allowed || ')))';
END
$$;

-- ---------------------------------------------------------------- Rights the functions below need
GRANT SELECT (id, case_id, creditor_id, kind, value, value_normalized, status, is_primary, invalidated_at, created_at) ON case_contacts TO legarec_definer;
GRANT SELECT (id, case_id, creditor_id, status, months, total_cents, document_id, document_sha256) ON payment_plans TO legarec_definer;
GRANT SELECT (officer_id) ON cases TO legarec_definer;
GRANT SELECT, INSERT (plan_id, case_id, creditor_id, contact_id, channel, destination_masked, expires_at),
  UPDATE (attempts, verified_at, used_at, closed_at) ON plan_signature_codes TO legarec_definer;
GRANT SELECT, INSERT (plan_id, case_id, creditor_id, signer_name, ip, user_agent, code_channel, code_destination_masked, consent_text, consent_version,
  document_id, document_sha256), UPDATE (seal) ON plan_signatures TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- As before (migration 20261205170000), and the key of the signatures read by the debtor who signs: it seals in its request.
CREATE OR REPLACE FUNCTION app.internal_key(wanted secret_name) RETURNS TABLE (id uuid, value_cipher bytea, rotated_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.value_cipher, s.rotated_at FROM public.vault_secrets s
  WHERE s.name = wanted AND s.kind = 'INTERNAL'
    AND (app.actor_kind() IN ('STAFF', 'SYSTEM') OR (app.actor_kind() = 'DEBTOR' AND wanted::text = 'PLAN_SEAL_KEY'))
$$;
CREATE OR REPLACE FUNCTION app.first_internal_key(wanted_id uuid, wanted secret_name, cipher bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF wanted::text NOT IN ('MAILBOX_SECRETS_KEY', 'ACCESS_CODE_KEY', 'LOOKUP_KEY', 'PLAN_SEAL_KEY')
    OR NOT (app.actor_kind() IN ('STAFF', 'SYSTEM') OR (app.actor_kind() = 'DEBTOR' AND wanted::text = 'PLAN_SEAL_KEY'))
    OR (wanted = 'MAILBOX_SECRETS_KEY' AND app.actor_kind() = 'STAFF' AND NOT app.acts_as_director('TECHNICAL')) THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.vault_secrets (id, name, value_cipher, rotation) VALUES (wanted_id, wanted, cipher, 'MANUAL')
  ON CONFLICT (name) WHERE status <> 'REVOKED' DO NOTHING;
END
$$;

-- What a code may be sent to: masked, never the value itself.
CREATE FUNCTION app.mask_contact(wanted_kind text, value text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE wanted_kind
    WHEN 'PHONE' THEN substr(value, 1, 2) || ' •• •• •• ' || right(value, 2)
    ELSE left(split_part(value, '@', 1), 1) || '•••@' || split_part(value, '@', 2)
  END
$$;

-- The contact of a case a code of signature goes to, for a channel: a mobile, or an e-mail address, neither invalid nor
-- replaced; the verified one first, then the main one, then the latest.
CREATE FUNCTION app.plan_code_contact(target uuid, wanted text) RETURNS TABLE (id uuid, value text, masked text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT k.id, k.value_normalized, app.mask_contact(k.kind::text, k.value_normalized) FROM public.case_contacts k
  WHERE k.case_id = target AND k.status <> 'INVALID' AND k.invalidated_at IS NULL
    AND CASE wanted WHEN 'SMS' THEN k.kind = 'PHONE' AND k.value_normalized ~ '^0[67][0-9]{8}$' WHEN 'EMAIL' THEN k.kind = 'EMAIL' AND k.value_normalized ~ '^[^@\s]+@[^@\s]+$' ELSE false END
  ORDER BY k.status = 'VERIFIED' DESC, k.is_primary DESC, k.created_at DESC
  LIMIT 1
$$;

-- The plan proposed to the debtor of the session on one of its open cases, with its PDF; nothing otherwise.
CREATE FUNCTION app.debtor_proposed_plan(target uuid) RETURNS TABLE (id uuid, case_id uuid, creditor_id uuid, months integer, total_cents integer,
  document_id uuid, document_sha256 text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT p.id, p.case_id, p.creditor_id, p.months, p.total_cents, p.document_id, p.document_sha256
  FROM public.payment_plans p JOIN public.cases c ON c.id = p.case_id
  WHERE p.case_id = target AND p.status = 'WAITING_DEBTOR' AND p.document_sha256 IS NOT NULL AND app.actor_kind() = 'DEBTOR'
    AND c.debtor_id = app.debtor_id() AND c.first_letter_on IS NOT NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL
$$;

-- Where the debtor of the session may receive a code for the plan proposed on this case: one per channel, masked.
CREATE FUNCTION app.debtor_plan_destinations(target uuid) RETURNS TABLE (channel text, destination text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.debtor_proposed_plan(target)) THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT 'SMS'::text, k.masked FROM app.plan_code_contact(target, 'SMS') k
    UNION ALL SELECT 'EMAIL'::text, k.masked FROM app.plan_code_contact(target, 'EMAIL') k;
END
$$;

-- « Recevoir un code de signature »: the code asked closes the one before; five an hour at most for a plan. The worker draws
-- it when it leaves. `outcome`: SENT, NO_CONTACT, TOO_MANY; LG404 without a plan proposed.
CREATE FUNCTION app.debtor_plan_code(target uuid, wanted text, OUT outcome text, OUT destination text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  contact record;
  made uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL OR wanted NOT IN ('SMS', 'EMAIL') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT * INTO plan FROM app.debtor_proposed_plan(target);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  PERFORM 1 FROM public.payment_plans p WHERE p.id = plan.id FOR UPDATE;
  SELECT * INTO contact FROM app.plan_code_contact(target, wanted);
  IF NOT FOUND THEN
    outcome := 'NO_CONTACT';
    RETURN;
  END IF;
  IF (SELECT count(*) FROM public.plan_signature_codes s WHERE s.plan_id = plan.id AND s.created_at > now() - interval '1 hour') >= 5 THEN
    outcome := 'TOO_MANY';
    RETURN;
  END IF;
  UPDATE public.plan_signature_codes s SET closed_at = now() WHERE s.plan_id = plan.id AND s.used_at IS NULL AND s.closed_at IS NULL;
  INSERT INTO public.plan_signature_codes (plan_id, case_id, creditor_id, contact_id, channel, destination_masked, expires_at)
  VALUES (plan.id, plan.case_id, plan.creditor_id, contact.id, wanted, contact.masked, now() + interval '10 minutes')
  RETURNING id INTO made;
  PERFORM app.enqueue(CASE wanted WHEN 'SMS' THEN 'sms' ELSE 'email' END, CASE wanted WHEN 'SMS' THEN 'plan-code-sms' ELSE 'plan-code-email' END,
    jsonb_build_object('code', made, 'plan', plan.id), 'plan-code:' || made::text, NULL);
  PERFORM app.log('PLAN_SIGNATURE_CODE_SENT', 'case', plan.case_id, jsonb_build_object('bySms', wanted = 'SMS'));
  outcome := 'SENT';
  destination := contact.masked;
END
$$;

-- The code typed, counted before it is compared, in a transaction of its own: a wrong one stays counted. `candidates`: its
-- digests under each value of the key, the current one first. `outcome`: OK, WRONG (with the tries left), CLOSED (the fifth
-- wrong one), NO_CODE (none sent, expired, used or closed); LG404 without a plan proposed.
CREATE FUNCTION app.debtor_check_plan_code(target uuid, candidates bytea[], OUT outcome text, OUT attempts_left integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  code record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT * INTO plan FROM app.debtor_proposed_plan(target);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  SELECT s.id, s.code_hmac, s.attempts INTO code FROM public.plan_signature_codes s
  WHERE s.plan_id = plan.id AND s.used_at IS NULL AND s.closed_at IS NULL AND s.code_hmac IS NOT NULL AND s.expires_at > now()
  ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    outcome := 'NO_CODE';
    attempts_left := 0;
    RETURN;
  END IF;
  UPDATE public.plan_signature_codes s SET attempts = s.attempts + 1 WHERE s.id = code.id;
  IF code.code_hmac = ANY (candidates) THEN
    UPDATE public.plan_signature_codes s SET verified_at = now() WHERE s.id = code.id;
    outcome := 'OK';
    attempts_left := 4 - code.attempts;
    RETURN;
  END IF;
  attempts_left := 4 - code.attempts;
  IF attempts_left <= 0 THEN
    UPDATE public.plan_signature_codes s SET closed_at = now() WHERE s.id = code.id;
    outcome := 'CLOSED';
  ELSE
    outcome := 'WRONG';
  END IF;
  PERFORM app.log('PLAN_SIGNATURE_REFUSED', 'case', plan.case_id, jsonb_build_object('left', attempts_left));
END
$$;

-- « Signer l'échéancier »: the plan as the debtor read it (fingerprint, total, installments; LG409 otherwise), after its code
-- was checked a moment ago. The plan becomes active, the code is used, the signature is written; the API seals it in the same
-- transaction (app.seal_plan_signature), and the worker writes the signed PDF then the e-mail of confirmation.
CREATE FUNCTION app.debtor_sign_plan(target uuid, fingerprint text, total integer, count integer, signer text, agent text, consent text, version text)
RETURNS TABLE (id uuid, plan_id uuid, case_id uuid, creditor_id uuid, signer_name text, signed_at timestamptz, ip text, user_agent text, code_channel text,
  code_destination_masked text, consent_text text, consent_version text, document_sha256 text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  code record;
  made uuid;
  told uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT * INTO plan FROM app.debtor_proposed_plan(target);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  PERFORM 1 FROM public.payment_plans p WHERE p.id = plan.id FOR UPDATE;
  IF plan.document_sha256 <> fingerprint OR plan.total_cents <> total OR plan.months <> count THEN
    PERFORM app.refuse('LG409');
  END IF;
  SELECT s.id, s.channel, s.destination_masked INTO code FROM public.plan_signature_codes s
  WHERE s.plan_id = plan.id AND s.verified_at IS NOT NULL AND s.verified_at > now() - interval '10 minutes'
    AND s.used_at IS NULL AND s.closed_at IS NULL
  ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.plan_signature_codes s SET used_at = now() WHERE s.id = code.id;
  UPDATE public.plan_approvals a SET decision = 'APPROVED', decided_at = now()
  WHERE a.plan_id = plan.id AND a.step = 'DEBTOR' AND a.decision = 'PENDING';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.payment_plans p SET status = 'ACTIVE', accepted_at = now(), accepted_ip = app.setting('ip')::inet, version = p.version + 1 WHERE p.id = plan.id;
  INSERT INTO public.plan_signatures (plan_id, case_id, creditor_id, signer_name, ip, user_agent, code_channel, code_destination_masked, consent_text,
    consent_version, document_id, document_sha256)
  VALUES (plan.id, plan.case_id, plan.creditor_id, btrim(signer), app.setting('ip')::inet, left(coalesce(agent, ''), 300), code.channel, code.destination_masked,
    consent, version, plan.document_id, plan.document_sha256)
  RETURNING plan_signatures.id INTO made;
  PERFORM app.add_case_event(plan.case_id, 'PLAN_SIGNED', 'Échéancier signé par le débiteur',
    plan.months || ' mensualités · code par ' || CASE code.channel WHEN 'SMS' THEN 'SMS' ELSE 'e-mail' END, 'success', true);
  -- Told to the colleague of the case, or to the collection manager for a case without one.
  SELECT coalesce(c.officer_id, (SELECT m.id FROM public.users m WHERE m.role = 'COLLECTION_MANAGER' AND m.status = 'ACTIVE' LIMIT 1)) INTO told
  FROM public.cases c WHERE c.id = plan.case_id;
  IF told IS NOT NULL THEN
    -- No plan_id: it names only the decisions on a plan (notifications_plan); the case says which one.
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
    VALUES (told, 'PLAN_SIGNED'::text::public.notification_kind, told, told, plan.case_id, plan.creditor_id, 1);
  END IF;
  PERFORM app.log('PLAN_SIGNED', 'case', plan.case_id, jsonb_build_object('months', least(plan.months, 999), 'bySms', code.channel = 'SMS'));
  PERFORM app.enqueue('pdf', 'plan-signed', jsonb_build_object('signature', made), 'plan-signed:' || made::text, NULL);
  RETURN QUERY SELECT s.id, s.plan_id, s.case_id, s.creditor_id, s.signer_name, s.signed_at, host(s.ip), s.user_agent, s.code_channel,
    s.code_destination_masked, s.consent_text, s.consent_version, s.document_sha256
  FROM public.plan_signatures s WHERE s.id = made;
END
$$;

-- The seal the API computed on the signature it has just written, once.
CREATE FUNCTION app.seal_plan_signature(target uuid, wanted bytea) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  UPDATE public.plan_signatures s SET seal = wanted
  WHERE s.id = target AND s.seal IS NULL AND s.case_id IN (SELECT c.id FROM public.cases c WHERE c.debtor_id = app.debtor_id());
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
END
$$;

-- No signature is ever left without its seal: checked when its transaction ends.
CREATE FUNCTION app.require_plan_seal() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.plan_signatures s WHERE s.id = NEW.id AND s.seal IS NULL) THEN
    RAISE EXCEPTION 'unsealed signature' USING ERRCODE = 'integrity_constraint_violation';
  END IF;
  RETURN NULL;
END
$$;

GRANT EXECUTE ON FUNCTION app.internal_key(secret_name), app.first_internal_key(uuid, secret_name, bytea) TO legarec_debtor;
GRANT EXECUTE ON FUNCTION app.debtor_plan_destinations(uuid), app.debtor_plan_code(uuid, text), app.debtor_check_plan_code(uuid, bytea[]),
  app.debtor_sign_plan(uuid, text, integer, integer, text, text, text, text), app.seal_plan_signature(uuid, bytea) TO legarec_debtor;
-- The owner of the tables attaches the trigger.
GRANT EXECUTE ON FUNCTION app.require_plan_seal() TO legarec_owner;
-- Without a code, no debtor accepts a plan any more: « Accepter cet échéancier » is gone (the route answers 410).
REVOKE EXECUTE ON FUNCTION app.debtor_accept_plan(uuid, text, integer, integer) FROM legarec_debtor;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- ---------------------------------------------------------------- Append-only, but the seal and the signed PDF, once each
CREATE FUNCTION app.keep_plan_signature() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_user = 'legarec_forgetter' THEN
    RETURN OLD;
  END IF;
  IF TG_OP = 'UPDATE' AND (to_jsonb(NEW) - 'seal' - 'signed_document_id') = (to_jsonb(OLD) - 'seal' - 'signed_document_id')
    AND (NEW.seal IS NOT DISTINCT FROM OLD.seal OR OLD.seal IS NULL)
    AND (NEW.signed_document_id IS NOT DISTINCT FROM OLD.signed_document_id OR OLD.signed_document_id IS NULL) THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'append-only table: %', TG_TABLE_NAME USING ERRCODE = 'insufficient_privilege';
END
$$;
CREATE TRIGGER keep_plan_signature BEFORE UPDATE OR DELETE ON plan_signatures FOR EACH ROW EXECUTE FUNCTION app.keep_plan_signature();
CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON plan_signatures FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_change();
CREATE CONSTRAINT TRIGGER require_plan_seal AFTER INSERT ON plan_signatures DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION app.require_plan_seal();

-- ---------------------------------------------------------------- Policies and column rights
CALL app.secure_case_table('plan_signature_codes');
CREATE POLICY definer_all ON plan_signature_codes TO legarec_definer USING (true) WITH CHECK (true);
-- The worker draws the code when it leaves, and reads where to.
GRANT SELECT (id, plan_id, case_id, creditor_id, contact_id, channel, code_hmac, expires_at, sent_at, used_at, closed_at), UPDATE (code_hmac, sent_at)
  ON plan_signature_codes TO legarec_worker;

CALL app.secure_case_table('plan_signatures', ARRAY['debtor', 'partner']);
CREATE POLICY definer_all ON plan_signatures TO legarec_definer USING (true) WITH CHECK (true);
-- The proof, for the team that reads the case: what was signed, by whom, when, from where, how.
GRANT SELECT (id, plan_id, case_id, creditor_id, signer_name, signed_at, ip, user_agent, code_channel, code_destination_masked, consent_text,
  consent_version, document_id, document_sha256, seal, signed_document_id) ON plan_signatures TO legarec_staff;
-- The debtor and the creditor: who signed, when, and the signed PDF.
GRANT SELECT (id, plan_id, case_id, creditor_id, signer_name, signed_at, code_channel, signed_document_id) ON plan_signatures TO legarec_debtor, legarec_partner;
-- The worker writes the signed PDF, once.
GRANT SELECT (id, plan_id, case_id, creditor_id, signer_name, signed_at, ip, user_agent, code_channel, code_destination_masked, consent_text,
  consent_version, document_id, document_sha256, seal, signed_document_id), UPDATE (signed_document_id) ON plan_signatures TO legarec_worker;

-- Nothing added to an anonymized case nor changed in it, whatever the role.
CREATE POLICY case_not_forgotten_add ON plan_signature_codes AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON plan_signature_codes AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_add ON plan_signatures AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON plan_signatures AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));

-- Retention: kept as long as the case, then gone with what it holds of the debtor (its name, its address). A trigger, as
-- app.forget_creditor_requests(): the forgetter's rights on these tables, nothing more. The signed PDF stays a document of
-- the case, purged with the others.
CREATE FUNCTION app.forget_plan_signatures() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  DELETE FROM public.plan_signature_codes WHERE case_id = NEW.id;
  DELETE FROM public.plan_signatures WHERE case_id = NEW.id;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_plan_signatures AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_plan_signatures();
CREATE POLICY forgetter_all ON plan_signature_codes TO legarec_forgetter USING (true) WITH CHECK (true);
CREATE POLICY forgetter_all ON plan_signatures TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON plan_signature_codes, plan_signatures TO legarec_forgetter;
