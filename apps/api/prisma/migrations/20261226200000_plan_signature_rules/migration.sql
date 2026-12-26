-- The rules of the signature of a plan (request of the user, 26/12/2026): a code closed at the tenth wrong try (the fifth
-- until now), five days to sign by default (fifteen), and the phone number the code went to kept in the proof.

ALTER TABLE plan_signature_codes DROP CONSTRAINT plan_signature_codes_attempts_check;
ALTER TABLE plan_signature_codes ADD CONSTRAINT plan_signature_codes_attempts_check CHECK (attempts BETWEEN 0 AND 10);

-- Append-only like the rest of the proof (app.keep_plan_signature), sealed with it, gone with the case. Null for a code sent
-- by e-mail, and for the signatures written before.
ALTER TABLE plan_signatures ADD COLUMN signer_phone text CHECK (signer_phone ~ '^0[67][0-9]{8}$');
GRANT SELECT (signer_phone) ON plan_signatures TO legarec_staff, legarec_worker;
GRANT INSERT (signer_phone) ON plan_signatures TO legarec_definer;

-- Without a setting of the firm, the plans that wait for their debtor have their five days from now: none expires at the
-- deployment (as at 20261217210000, past the forced policies for these lines alone).
ALTER TABLE payment_plans NO FORCE ROW LEVEL SECURITY;
ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
UPDATE payment_plans SET proposed_at = now()
WHERE status = 'WAITING_DEBTOR' AND NOT EXISTS (SELECT 1 FROM settings s WHERE s.key = 'firm.regles.plan-expiry');
ALTER TABLE settings FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_plans FORCE ROW LEVEL SECURITY;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE OR REPLACE FUNCTION app.plan_days(wanted text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT least(greatest(coalesce(
    (SELECT substring(btrim(s.value #>> '{}') FROM '^[0-9]{1,2}')::integer FROM public.settings s WHERE s.key = 'firm.regles.' || wanted),
    d.fallback), d.low), d.high)
  FROM (VALUES ('plan-tolerance', 8, 1, 30), ('plan-expiry', 5, 3, 60), ('plan-reminder', 3, 1, 15)) AS d (name, fallback, low, high)
  WHERE d.name = wanted
$$;

CREATE OR REPLACE FUNCTION app.debtor_check_plan_code(target uuid, candidates bytea[], OUT outcome text, OUT attempts_left integer)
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
    attempts_left := 9 - code.attempts;
    RETURN;
  END IF;
  attempts_left := 9 - code.attempts;
  IF attempts_left <= 0 THEN
    UPDATE public.plan_signature_codes s SET closed_at = now() WHERE s.id = code.id;
    outcome := 'CLOSED';
  ELSE
    outcome := 'WRONG';
  END IF;
  PERFORM app.log('PLAN_SIGNATURE_REFUSED', 'case', plan.case_id, jsonb_build_object('left', attempts_left));
END
$$;

-- As before, and the number: what it returns changes, so it is made again.
DROP FUNCTION app.debtor_sign_plan(uuid, text, integer, integer, text, text, text, text);
CREATE FUNCTION app.debtor_sign_plan(target uuid, fingerprint text, total integer, count integer, signer text, agent text, consent text, version text)
RETURNS TABLE (id uuid, plan_id uuid, case_id uuid, creditor_id uuid, signer_name text, signed_at timestamptz, ip text, user_agent text, code_channel text,
  code_destination_masked text, consent_text text, consent_version text, document_sha256 text, signer_phone text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  code record;
  made uuid;
  told uuid;
  phone text;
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
  SELECT s.id, s.channel, s.destination_masked, s.contact_id INTO code FROM public.plan_signature_codes s
  WHERE s.plan_id = plan.id AND s.verified_at IS NOT NULL AND s.verified_at > now() - interval '10 minutes'
    AND s.used_at IS NULL AND s.closed_at IS NULL
  ORDER BY s.created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.plan_signature_codes s SET used_at = now() WHERE s.id = code.id;
  -- The number the code went to, whole: a contact is never rewritten, only invalidated. None for a code by e-mail.
  IF code.channel = 'SMS' THEN
    SELECT k.value_normalized INTO phone FROM public.case_contacts k WHERE k.id = code.contact_id AND k.case_id = plan.case_id AND k.kind = 'PHONE';
  END IF;
  UPDATE public.plan_approvals a SET decision = 'APPROVED', decided_at = now()
  WHERE a.plan_id = plan.id AND a.step = 'DEBTOR' AND a.decision = 'PENDING';
  IF NOT FOUND THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.payment_plans p SET status = 'ACTIVE', accepted_at = now(), accepted_ip = app.setting('ip')::inet, version = p.version + 1 WHERE p.id = plan.id;
  INSERT INTO public.plan_signatures (plan_id, case_id, creditor_id, signer_name, ip, user_agent, code_channel, code_destination_masked, consent_text,
    consent_version, document_id, document_sha256, signer_phone)
  VALUES (plan.id, plan.case_id, plan.creditor_id, btrim(signer), app.setting('ip')::inet, left(coalesce(agent, ''), 300), code.channel, code.destination_masked,
    consent, version, plan.document_id, plan.document_sha256, phone)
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
    s.code_destination_masked, s.consent_text, s.consent_version, s.document_sha256, s.signer_phone
  FROM public.plan_signatures s WHERE s.id = made;
END
$$;

REVOKE ALL ON FUNCTION app.debtor_sign_plan(uuid, text, integer, integer, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.debtor_sign_plan(uuid, text, integer, integer, text, text, text, text) TO legarec_debtor;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
