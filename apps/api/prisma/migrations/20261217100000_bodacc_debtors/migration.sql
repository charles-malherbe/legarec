-- The BODACC for each company debtor, and the score drawn from it (request of the user, 17/12/2026, « Ajouter BODACC
-- calcul score pour débiteurs »). The worker asks the open API of the DILA with the SIREN of a company debtor alone, when
-- its case is opened, then every week while a case is open, and on « Actualiser »; it keeps the announcements found and a
-- score from 0 to 100 with its level and the detail of its factors. A collective procedure found that way is a notice of
-- the watch (migration 20261207210000_insolvency_watch): it holds the cases of the debtor in the same way. Individuals and
-- sole traders are never asked.

-- ---------------------------------------------------------------- The mandataire named by a judgment
-- « désignant mandataire judiciaire X … »: the name of the professional the court designates, read by the worker, to whom
-- the claim is declared. Never the debtor's.
ALTER TABLE insolvency_notices ADD COLUMN administrator text
  CHECK (char_length(btrim(administrator)) BETWEEN 3 AND 200 AND administrator !~ '[[:cntrl:]]');
GRANT SELECT (administrator) ON insolvency_notices TO legarec_staff;
GRANT SELECT (administrator), INSERT (administrator) ON insolvency_notices TO legarec_worker;

-- ---------------------------------------------------------------- Lists of values
CREATE TYPE announcement_family AS ENUM (
  'COLLECTIVE', 'CONCILIATION', 'PROFESSIONAL_RECOVERY', 'CREATION', 'REGISTRATION', 'CHANGE', 'SALE', 'REMOVAL', 'ACCOUNTS', 'OTHER'
);
CREATE TYPE bodacc_level AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- ---------------------------------------------------------------- The announcements of a debtor
-- What the BODACC publishes about the company: the facts the score reads, a few words, the page at the BODACC. Replaced
-- whole at each reading; gone with the debtor's SIREN or its anonymization (trigger below).
CREATE TABLE debtor_announcements (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  debtor_id uuid NOT NULL REFERENCES debtors (id),
  bodacc_id text NOT NULL CHECK (bodacc_id ~ '^[A-Z][0-9]{6,20}$'),
  kind insolvency_kind NOT NULL,
  family announcement_family NOT NULL,
  published_on date NOT NULL,
  court text CHECK (char_length(btrim(court)) BETWEEN 1 AND 200 AND court !~ '[[:cntrl:]]'),
  -- The judgment, for a collective procedure only.
  nature insolvency_nature CHECK (nature IS NULL OR family = 'COLLECTIVE'),
  summary text CHECK (char_length(btrim(summary)) BETWEEN 1 AND 300 AND summary !~ '[[:cntrl:]]'),
  administrator text CHECK (char_length(btrim(administrator)) BETWEEN 3 AND 200 AND administrator !~ '[[:cntrl:]]'),
  changes text[] NOT NULL DEFAULT '{}' CHECK (changes <@ ARRAY['MANAGEMENT', 'SEAT', 'CAPITAL', 'DISSOLUTION']::text[]),
  seller boolean NOT NULL DEFAULT false,
  accounts_closed_on date,
  registered_on date,
  url text NOT NULL CHECK (url ~ '^https://www\.bodacc\.fr/[A-Za-z0-9/._?=:&%-]+$' AND char_length(url) <= 302),
  recorded_at timestamptz(3) NOT NULL DEFAULT now(),
  CONSTRAINT debtor_announcements_once UNIQUE (debtor_id, bodacc_id)
);
CREATE INDEX debtor_announcements_debtor ON debtor_announcements (debtor_id, published_on DESC);

CALL app.secure('debtor_announcements');
-- Seen by whoever sees the debtor, that is a case of theirs: the policy of the debtors decides. Never by a creditor.
CREATE POLICY staff_read ON debtor_announcements FOR SELECT TO legarec_staff USING (debtor_id IN (SELECT d.id FROM public.debtors d));
CREATE POLICY worker_all ON debtor_announcements TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, debtor_id, bodacc_id, kind, family, published_on, court, nature, summary, administrator, changes, seller, accounts_closed_on,
  registered_on, url, recorded_at) ON debtor_announcements TO legarec_staff;
GRANT SELECT (id, debtor_id, bodacc_id, kind, family, published_on, court, nature, summary, administrator, changes, seller, accounts_closed_on,
  registered_on, url, recorded_at),
  INSERT (debtor_id, bodacc_id, kind, family, published_on, court, nature, summary, administrator, changes, seller, accounts_closed_on, registered_on, url),
  DELETE ON debtor_announcements TO legarec_worker;

-- ---------------------------------------------------------------- The score of a debtor
-- One line per debtor read: the SIREN asked, when, the score, its level and its factors (a list of the API, checked by
-- Zod when it is read), how many announcements were found.
CREATE TABLE debtor_bodacc (
  debtor_id uuid PRIMARY KEY REFERENCES debtors (id),
  siren text NOT NULL CHECK (siren ~ '^[0-9]{9}$'),
  checked_at timestamptz(3) NOT NULL DEFAULT now(),
  score integer NOT NULL CHECK (score BETWEEN 0 AND 100),
  level bodacc_level NOT NULL,
  factors jsonb NOT NULL CHECK (jsonb_typeof(factors) = 'array' AND jsonb_array_length(factors) <= 10),
  announcements integer NOT NULL CHECK (announcements >= 0),
  -- The level always says the score: 0–24, 25–49, 50–74, 75–100.
  CONSTRAINT debtor_bodacc_level CHECK (level = CASE WHEN score >= 75 THEN 'CRITICAL'::bodacc_level WHEN score >= 50 THEN 'HIGH'::bodacc_level
    WHEN score >= 25 THEN 'MEDIUM'::bodacc_level ELSE 'LOW'::bodacc_level END)
);
CREATE INDEX debtor_bodacc_checked ON debtor_bodacc (checked_at);

CALL app.secure('debtor_bodacc');
CREATE POLICY staff_read ON debtor_bodacc FOR SELECT TO legarec_staff USING (debtor_id IN (SELECT d.id FROM public.debtors d));
CREATE POLICY worker_all ON debtor_bodacc TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (debtor_id, siren, checked_at, score, level, factors, announcements) ON debtor_bodacc TO legarec_staff;
GRANT SELECT (debtor_id, siren, checked_at, score, level, factors, announcements),
  INSERT (debtor_id, siren, checked_at, score, level, factors, announcements),
  UPDATE (siren, checked_at, score, level, factors, announcements) ON debtor_bodacc TO legarec_worker;

-- ---------------------------------------------------------------- The functions
GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (debtor_id), DELETE ON debtor_announcements, debtor_bodacc TO legarec_definer;
CREATE POLICY definer_forget ON debtor_announcements FOR DELETE TO legarec_definer USING (true);
CREATE POLICY definer_read ON debtor_announcements FOR SELECT TO legarec_definer USING (true);
CREATE POLICY definer_forget ON debtor_bodacc FOR DELETE TO legarec_definer USING (true);
CREATE POLICY definer_read ON debtor_bodacc FOR SELECT TO legarec_definer USING (true);
-- « Annuler » after « Lever la suspension »: the lines lifted go back to holding the case (app.restore_insolvency).
GRANT SELECT (lifted_by) ON case_insolvencies TO legarec_definer;
CREATE POLICY definer_restore ON case_insolvencies FOR UPDATE TO legarec_definer USING (lifted_at IS NOT NULL) WITH CHECK (lifted_at IS NULL);
SET LOCAL ROLE legarec_definer;

-- A SIREN changed or removed, a debtor anonymized: what the BODACC said of the former company goes at once; the next
-- reading starts again from the new SIREN.
CREATE FUNCTION app.forget_debtor_bodacc() RETURNS trigger
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.siren IS DISTINCT FROM OLD.siren OR (NEW.anonymized_at IS NOT NULL AND OLD.anonymized_at IS NULL) THEN
    DELETE FROM public.debtor_announcements WHERE debtor_id = NEW.id;
    DELETE FROM public.debtor_bodacc WHERE debtor_id = NEW.id;
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.forget_debtor_bodacc() FROM PUBLIC;
-- As app.open_delegations(): the owner of the table runs the trigger.
GRANT EXECUTE ON FUNCTION app.forget_debtor_bodacc() TO legarec_owner;

-- As before (migration 20261207210000_insolvency_watch), and the Responsable du recouvrement told too, besides the officer
-- of the case (request of the user, 17/12/2026): « notification au gestionnaire du dossier (et au Responsable) ».
CREATE OR REPLACE FUNCTION app.tell_insolvency(target uuid, notice uuid, detail text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  chosen record;
  officer uuid;
  manager uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id, c.officer_id INTO chosen FROM public.cases c
  WHERE c.id = target AND c.closed_on IS NULL AND c.anonymized_at IS NULL
    AND EXISTS (SELECT 1 FROM public.debtors d JOIN public.insolvency_notices n ON n.siren = d.siren WHERE d.id = c.debtor_id AND n.id = notice)
  FOR UPDATE OF c;
  IF chosen.id IS NULL OR EXISTS (SELECT 1 FROM public.case_insolvencies i WHERE i.case_id = target AND i.notice_id = notice) THEN
    RETURN false;
  END IF;
  INSERT INTO public.case_insolvencies (case_id, creditor_id, notice_id) VALUES (chosen.id, chosen.creditor_id, notice);
  PERFORM app.add_case_event(chosen.id, 'INSOLVENCY_PUBLISHED', 'Procédure collective publiée au BODACC', detail, 'danger'::public.event_tone, false);
  SELECT u.id INTO officer FROM public.users u WHERE u.id = chosen.officer_id AND u.status = 'ACTIVE';
  SELECT u.id INTO manager FROM public.users u WHERE u.role = 'COLLECTION_MANAGER' AND u.status = 'ACTIVE' ORDER BY u.id LIMIT 1;
  IF officer IS NOT NULL THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id)
    VALUES (officer, 'DEBTOR_INSOLVENT'::text::public.notification_kind, officer, officer, chosen.id, chosen.creditor_id);
  END IF;
  IF manager IS NOT NULL AND manager IS DISTINCT FROM officer THEN
    INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id)
    VALUES (manager, 'DEBTOR_INSOLVENT'::text::public.notification_kind, manager, manager, chosen.id, chosen.creditor_id);
  END IF;
  RETURN true;
END
$$;

-- « Annuler » in the message that follows « Lever la suspension » (17/12/2026): the lines of the case that the same
-- colleague lifted in the last 15 minutes, at the same instant, hold the case again, as many as the toast says
-- (`expected`, refused otherwise: LG409). The manager, or the Director on a case of their own, as for the lifting. The
-- history and the audit say it; the reason typed stays in the history line of the lifting.
CREATE FUNCTION app.restore_insolvency(target uuid, expected integer) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  me uuid := app.user_id();
  chosen record;
  latest timestamptz;
  restored integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR me IS NULL OR app.staff_role() NOT IN ('COLLECTION_MANAGER', 'DIRECTOR') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.officer_id, c.closed_on, c.anonymized_at INTO chosen FROM public.cases c WHERE c.id = target FOR UPDATE OF c;
  IF chosen.id IS NULL OR NOT app.can_read_case(chosen.officer_id) THEN
    PERFORM app.refuse('LG404');
  END IF;
  IF NOT app.can_act_on_case(chosen.officer_id) THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT max(i.lifted_at) INTO latest FROM public.case_insolvencies i
  WHERE i.case_id = target AND i.lifted_by = me AND i.lifted_at > now() - interval '15 minutes';
  SELECT count(*)::integer INTO restored FROM public.case_insolvencies i WHERE i.case_id = target AND i.lifted_at = latest AND i.lifted_by = me;
  IF chosen.closed_on IS NOT NULL OR chosen.anonymized_at IS NOT NULL OR latest IS NULL OR restored IS DISTINCT FROM expected THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.case_insolvencies i SET lifted_at = NULL, lifted_by = NULL, lift_reason = NULL
  WHERE i.case_id = target AND i.lifted_at = latest AND i.lifted_by = me;
  PERFORM app.log('INSOLVENCY_SUSPENSION_RESTORED', 'case', target, jsonb_build_object('count', least(restored, 999)));
  PERFORM app.add_case_event(target, 'INSOLVENCY_RESTORED', 'Suspension rétablie (procédure collective)', NULL, 'danger'::public.event_tone, false);
  RETURN restored;
END
$$;
REVOKE ALL ON FUNCTION app.restore_insolvency(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.restore_insolvency(uuid, integer) TO legarec_staff;

-- As before (migration 20261213100000_email_checks), with the switch « BODACC ».
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.telephonie.mode', 'technical.telephonie.archive-host', 'technical.telephonie.archive-port',
    'technical.telephonie.archive-user', 'technical.telephonie.archive-folder', 'technical.telephonie.archive-fingerprint',
    'technical.verification.mode', 'technical.verification.monthly', 'technical.verification.new', 'technical.bodacc.enabled',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

CREATE TRIGGER debtors_forget_bodacc AFTER UPDATE OF siren, anonymized_at ON debtors FOR EACH ROW EXECUTE FUNCTION app.forget_debtor_bodacc();
