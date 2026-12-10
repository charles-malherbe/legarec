-- « Demandes », what the user answered on 07/12/2026:
-- - question 340: a letter came back and the address of the case is « à vérifier »: a request « Adresse à vérifier » waits
--   in the creditor's space by itself, with the usual notice by e-mail; it is withdrawn once the address is confirmed or
--   changed. No author: the application asked it.
-- - question 351: a creditor without any active account in its space is asked by e-mail, at the address of its main
--   contact (`channel` EMAIL), instead of the refusal NO_CREDITOR_ACCOUNT.
-- - question 346: the creditor reads, on its case, the collective procedure of the debtor told to the case and not lifted.

ALTER TYPE creditor_request_topic ADD VALUE 'ADDRESS_CHECK';
CREATE TYPE creditor_request_channel AS ENUM ('SPACE', 'EMAIL');

ALTER TABLE creditor_requests
  ADD COLUMN channel creditor_request_channel NOT NULL DEFAULT 'SPACE',
  ALTER COLUMN author_id DROP NOT NULL,
  -- Asked by the application: only in the space. By e-mail: always by a colleague, who confirmed it.
  ADD CONSTRAINT creditor_requests_author CHECK (author_id IS NOT NULL OR channel = 'SPACE'),
  -- A request of the application is withdrawn by the application when the address is settled: by nobody.
  DROP CONSTRAINT creditor_requests_cancel,
  ADD CONSTRAINT creditor_requests_cancel CHECK (CASE WHEN state = 'CANCELLED' THEN cancelled_at IS NOT NULL AND (cancelled_by IS NOT NULL OR author_id IS NULL)
    ELSE cancelled_by IS NULL AND cancelled_at IS NULL END);
-- One request of the application waits per case at most.
CREATE UNIQUE INDEX creditor_requests_automatic_open ON creditor_requests (case_id) WHERE author_id IS NULL AND state = 'OPEN';

GRANT SELECT (channel) ON creditor_requests TO legarec_staff;
-- The worker sends the notice of a request of the application: it reads whether it still waits.
GRANT SELECT (id, case_id, creditor_id, state, author_id) ON creditor_requests TO legarec_worker;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id) ON creditor_contacts TO legarec_definer;
-- Whether the address of a case is still to check when the worker asks.
GRANT SELECT (address_check_since) ON cases TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- « Demander au créancier », confirmed by a colleague who acts on the case. `expected`: the number of accounts of the
-- creditor the confirmation named; 0 when it named the main contact `contact`, asked by e-mail (question 351).
-- `outcome`: ASKED, CASE_CLOSED, NO_CREDITOR_ACCOUNT (accounts named, none left), NO_CREDITOR_CONTACT (no account, and no main contact with an address), CHANGED (another
-- number of accounts, or another main contact, since). `recipients`: the active accounts of the creditor's space, each
-- told by e-mail; or the main contact alone, sent the request itself. `channel`: SPACE or EMAIL.
DROP FUNCTION app.ask_creditor(uuid, creditor_request_topic, text, integer);
CREATE FUNCTION app.ask_creditor(target uuid, wanted_topic creditor_request_topic, wanted_text text, expected integer, contact uuid,
  OUT outcome text, OUT asked uuid, OUT recipients uuid[], OUT channel text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about record;
  main uuid;
BEGIN
  -- The request of the application is asked by the application alone.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR wanted_topic::text = 'ADDRESS_CHECK' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id, c.officer_id, c.closed_on, c.anonymized_at INTO about FROM public.cases c WHERE c.id = target;
  IF NOT FOUND OR NOT app.can_act_on_case(about.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  IF about.closed_on IS NOT NULL OR about.anonymized_at IS NOT NULL THEN
    outcome := 'CASE_CLOSED';
    RETURN;
  END IF;
  SELECT coalesce(array_agg(u.id ORDER BY u.id), '{}') INTO recipients
  FROM public.users u JOIN public.creditors k ON k.id = u.creditor_id
  WHERE u.creditor_id = about.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE' AND k.portal_enabled;
  IF cardinality(recipients) > 0 OR expected IS DISTINCT FROM 0 THEN
    -- A confirmation that named accounts no longer there (the sheet of a call asks the space only).
    IF cardinality(recipients) = 0 THEN
      outcome := 'NO_CREDITOR_ACCOUNT';
      recipients := NULL;
      RETURN;
    END IF;
    IF cardinality(recipients) IS DISTINCT FROM expected THEN
      outcome := 'CHANGED';
      recipients := NULL;
      RETURN;
    END IF;
    channel := 'SPACE';
  ELSE
    SELECT t.id INTO main FROM public.creditor_contacts t
    WHERE t.creditor_id = about.creditor_id AND t.is_main AND nullif(btrim(t.email::text), '') IS NOT NULL;
    IF main IS NULL THEN
      outcome := 'NO_CREDITOR_CONTACT';
      recipients := NULL;
      RETURN;
    END IF;
    IF contact IS DISTINCT FROM main THEN
      outcome := 'CHANGED';
      recipients := NULL;
      RETURN;
    END IF;
    recipients := ARRAY[main];
    channel := 'EMAIL';
  END IF;
  INSERT INTO public.creditor_requests (case_id, creditor_id, topic, text, author_id, channel)
  VALUES (about.id, about.creditor_id, wanted_topic, btrim(wanted_text), app.user_id(), channel::public.creditor_request_channel)
  RETURNING id INTO asked;
  outcome := 'ASKED';
END
$$;

-- For the worker alone, when a letter came back and the address of the case became « à vérifier » (question 340): a
-- request « Adresse à vérifier » waits in the creditor's space, unless one already waits for the case, the case is closed
-- or nobody could read it (no active account: nothing is sent to the contact by itself). `recipients`: the accounts told.
CREATE FUNCTION app.ask_creditor_address(target uuid, wanted_text text, OUT asked uuid, OUT recipients uuid[])
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  about record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id INTO about FROM public.cases c
  WHERE c.id = target AND c.closed_on IS NULL AND c.anonymized_at IS NULL AND c.address_check_since IS NOT NULL;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.creditor_requests r WHERE r.case_id = target AND r.author_id IS NULL AND r.state = 'OPEN') THEN
    RETURN;
  END IF;
  SELECT array_agg(u.id ORDER BY u.id) INTO recipients
  FROM public.users u JOIN public.creditors k ON k.id = u.creditor_id
  WHERE u.creditor_id = about.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE' AND k.portal_enabled;
  IF recipients IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.creditor_requests (case_id, creditor_id, topic, text, author_id)
  VALUES (about.id, about.creditor_id, 'ADDRESS_CHECK'::text::public.creditor_request_topic, btrim(wanted_text), NULL)
  RETURNING id INTO asked;
END
$$;

-- The address confirmed or changed (« Confirmer l'adresse », « Modifier le débiteur », the anonymization): the request of
-- the application that waits for the case has nothing more to ask, and leaves the creditor's space.
CREATE FUNCTION app.withdraw_address_request() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.creditor_requests r SET state = 'CANCELLED', cancelled_at = now()
  WHERE r.case_id = NEW.id AND r.author_id IS NULL AND r.state = 'OPEN';
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION app.ask_creditor(uuid, creditor_request_topic, text, integer, uuid), app.ask_creditor_address(uuid, text),
  app.withdraw_address_request() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.ask_creditor(uuid, creditor_request_topic, text, integer, uuid) TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.ask_creditor_address(uuid, text) TO legarec_worker;
-- The owner of the tables sets the trigger below.
GRANT EXECUTE ON FUNCTION app.withdraw_address_request() TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
-- After the trigger that lifts the check when the address changes (`cases_address_changed`, before the update).
CREATE TRIGGER cases_withdraw_address_request AFTER UPDATE ON cases
  FOR EACH ROW WHEN (OLD.address_check_since IS NOT NULL AND NEW.address_check_since IS NULL) EXECUTE FUNCTION app.withdraw_address_request();

-- ---------------------------------------------------------------- Question 346
-- The creditor reads the notices told to its cases (`app.tell_insolvency`), and whether they are lifted: neither the
-- reason nor who lifted them, nor the notices of a debtor it has no case with.
CREATE POLICY partner_read ON case_insolvencies FOR SELECT TO legarec_partner USING (case_id IN (SELECT c.id FROM public.cases c));
GRANT SELECT (case_id, creditor_id, notice_id, lifted_at) ON case_insolvencies TO legarec_partner;
CREATE POLICY partner_read ON insolvency_notices FOR SELECT TO legarec_partner USING (id IN (SELECT i.notice_id FROM public.case_insolvencies i));
GRANT SELECT (id, kind, published_on, nature, judged_on) ON insolvency_notices TO legarec_partner;
