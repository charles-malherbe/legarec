-- Follow-up of the payment plans (request of the user of 17/12/2026, « Améliorer système d'échéanciers », choices
-- « Corriger les défauts », « Rappels automatiques », « Créancier et suivi », « Tolérance de 8 jours », « Expire après
-- 15 jours »):
--   * the months a plan may run without approvals are those of the mandate of the creditor (« Échéancier sans accord »),
--     else « Durée maximale sans validation » of Paramètres (app.plan_threshold);
--   * « Annuler le plan » (app.cancel_plan) and « Modifier le plan » (app.revise_plan): the new version replaces the open
--     one in the same transaction, never a 409 for the plan it replaces;
--   * the worker writes what the plans become (app.follow_plans): in default once an installment stays unpaid beyond the
--     tolerance (8 days), on track again once caught up, done once paid, expired when proposed and not signed (15 days);
--   * the worker reminds each installment by e-mail a few days before (3) and tells it unpaid the day after
--     (app.installment_notices_due, app.queue_installment_notice), once per installment (installment_notices).

-- ---------------------------------------------------------------- Columns

ALTER TABLE payment_plans
  -- « Modifier le plan »: the plan this one replaces, of the same case.
  ADD COLUMN replaces_id uuid,
  -- When it was proposed to its debtor: the start of the days it is left to sign it.
  ADD COLUMN proposed_at timestamptz(3),
  -- When it last went into default; when it ended (paid, cancelled or expired).
  ADD COLUMN defaulted_at timestamptz(3),
  ADD COLUMN ended_at timestamptz(3),
  -- « Annuler le plan »: who, and why (erased with the case, as the reasons of the approvals).
  ADD COLUMN cancelled_by uuid REFERENCES users (id),
  ADD COLUMN cancel_reason text CHECK (length(btrim(cancel_reason)) BETWEEN 1 AND 500),
  ADD CONSTRAINT payment_plans_replaces FOREIGN KEY (replaces_id, case_id) REFERENCES payment_plans (id, case_id),
  ADD CONSTRAINT payment_plans_replaces_other CHECK (replaces_id IS DISTINCT FROM id);
CREATE UNIQUE INDEX payment_plans_replaced_once ON payment_plans (replaces_id) WHERE replaces_id IS NOT NULL;

-- Those that wait for their debtor at this migration have their days from now: none expires at the deployment.
-- Every plan waiting for its debtor, whatever its case: the owner reads them past their policies for this one line
-- (the policies are forced on it, and it would see none; 20261217195900_invoices_rewritten_whole).
ALTER TABLE payment_plans NO FORCE ROW LEVEL SECURITY;
UPDATE payment_plans SET proposed_at = now() WHERE status = 'WAITING_DEBTOR';
ALTER TABLE payment_plans FORCE ROW LEVEL SECURITY;

-- A plan in default still holds its case: the next one replaces it (« Modifier le plan »), it is never asked beside it.
DROP INDEX payment_plans_one_open;
CREATE UNIQUE INDEX payment_plans_one_open ON payment_plans (case_id) WHERE status IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE', 'DEFAULT');
CREATE INDEX payment_plans_waiting ON payment_plans (proposed_at) WHERE status = 'WAITING_DEBTOR';

-- The day it is proposed to its debtor, whoever makes it so (the team, the manager, the creditor).
CREATE FUNCTION app.plan_proposed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'WAITING_DEBTOR' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'WAITING_DEBTOR') THEN
    NEW.proposed_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER plan_proposed BEFORE INSERT OR UPDATE OF status ON payment_plans FOR EACH ROW EXECUTE FUNCTION app.plan_proposed();

-- The automatic e-mails of an installment: an e-mail line written by the worker has no author.
ALTER TABLE sendings DROP CONSTRAINT sendings_template_check;
ALTER TABLE sendings ADD CONSTRAINT sendings_template_check
  CHECK (template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'CLEARANCE', 'INSTALLMENT', 'INSTALLMENT_MISSED', 'DOCUMENT', 'PORTAL_NOTICE',
    'IMPORTED'));
ALTER TABLE sendings ALTER COLUMN created_by DROP NOT NULL;
ALTER TABLE sendings ADD CONSTRAINT sendings_author CHECK (created_by IS NOT NULL OR (channel = 'EMAIL' AND template IN ('INSTALLMENT', 'INSTALLMENT_MISSED')));
ALTER TABLE sendings ADD CONSTRAINT sendings_missed_email CHECK (template <> 'INSTALLMENT_MISSED' OR (channel = 'EMAIL' AND created_by IS NULL));

-- ---------------------------------------------------------------- The e-mails of each installment, once

CREATE TABLE installment_notices (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  plan_id uuid NOT NULL,
  installment_id uuid NOT NULL REFERENCES installments (id),
  -- REMINDER: before its date; MISSED: unpaid the day after.
  kind text NOT NULL CHECK (kind IN ('REMINDER', 'MISSED')),
  sending_id uuid REFERENCES sendings (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (plan_id, case_id) REFERENCES payment_plans (id, case_id),
  UNIQUE (installment_id, kind)
);
CALL app.secure_case_table('installment_notices');
CREATE POLICY definer_all ON installment_notices TO legarec_definer USING (true) WITH CHECK (true);
GRANT SELECT (id, case_id, creditor_id, plan_id, installment_id, kind, sending_id, created_at) ON installment_notices TO legarec_staff, legarec_worker;
GRANT SELECT (id, case_id, creditor_id, plan_id, installment_id, kind, sending_id), INSERT (case_id, creditor_id, plan_id, installment_id, kind),
  UPDATE (sending_id) ON installment_notices TO legarec_definer;
CREATE TRIGGER refuse_truncate BEFORE TRUNCATE ON installment_notices FOR EACH STATEMENT EXECUTE FUNCTION app.refuse_change();
-- Written by its function alone, never on a case anonymized.
CREATE POLICY case_not_forgotten_add ON installment_notices AS RESTRICTIVE FOR INSERT TO legarec_definer WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON installment_notices AS RESTRICTIVE FOR UPDATE TO legarec_definer USING (app.case_writable(case_id));

-- The notice of a plan expired names its case, as that of a signature.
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
    SELECT 'PLAN_EXPIRED'
  ) kinds;
  EXECUTE 'ALTER TABLE public.notifications DROP CONSTRAINT notifications_case, ADD CONSTRAINT notifications_case CHECK '
    || '(case_id IS NULL OR (creditor_id IS NOT NULL AND kind::text IN (' || allowed || ')))';
END
$$;

-- ---------------------------------------------------------------- Rights

GRANT SELECT (replaces_id, proposed_at, defaulted_at, ended_at, cancelled_by, cancel_reason) ON payment_plans TO legarec_staff;
GRANT SELECT (created_at, replaces_id, proposed_at, defaulted_at, ended_at) ON payment_plans TO legarec_worker;
-- The promise of payment that holds a case (question 218): the worker reads it before an e-mail of an installment.
GRANT SELECT (promise_on, qualified_at) ON calls TO legarec_worker;
GRANT SELECT (id, case_id, creditor_id, status, months, total_cents, version, requested_by, created_at, replaces_id, proposed_at, defaulted_at, ended_at),
  UPDATE (status, version, replaces_id, defaulted_at, ended_at, cancelled_by, cancel_reason) ON payment_plans TO legarec_definer;
GRANT SELECT (id, creditor_id, starts_on, ends_on, plan_months_without_consent) ON mandates TO legarec_definer;
GRANT SELECT (id, creditor_id, debtor_id, officer_id, mandate_id, closed_on, anonymized_at) ON cases TO legarec_definer;
GRANT SELECT (id, case_id, plan_id, number, amount_cents, due_on) ON installments TO legarec_definer;
GRANT SELECT (case_id, amount_cents, status, received_on) ON payments TO legarec_definer;
GRANT SELECT (id, case_id, kind, status) ON case_contacts TO legarec_definer;
GRANT INSERT (case_id, creditor_id, channel, template, contact_id) ON sendings TO legarec_definer;
CREATE POLICY definer_installment ON sendings FOR INSERT TO legarec_definer
  WITH CHECK (channel = 'EMAIL' AND template IN ('INSTALLMENT', 'INSTALLMENT_MISSED') AND created_by IS NULL);
GRANT INSERT (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count) ON notifications TO legarec_definer;
-- The reason of a cancellation goes with the case, as those of the approvals.
GRANT SELECT (case_id, cancel_reason), UPDATE (cancel_reason) ON payment_plans TO legarec_forgetter;

-- ---------------------------------------------------------------- Functions

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- A day setting of the plans (Paramètres › Règles et validations), bounded as PLAN_DAYS of @legarec/contracts.
CREATE FUNCTION app.plan_days(wanted text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT least(greatest(coalesce(
    (SELECT substring(btrim(s.value #>> '{}') FROM '^[0-9]{1,2}')::integer FROM public.settings s WHERE s.key = 'firm.regles.' || wanted),
    d.fallback), d.low), d.high)
  FROM (VALUES ('plan-tolerance', 8, 1, 30), ('plan-expiry', 15, 3, 60), ('plan-reminder', 3, 1, 15)) AS d (name, fallback, low, high)
  WHERE d.name = wanted
$$;

-- The months a plan of this case may run without approvals (17/12/2026): « Échéancier sans accord » of the mandate of its
-- creditor in force today, else that of the case, else « Durée maximale sans validation » of Paramètres, else 6. Null for
-- a case the person does not read.
CREATE FUNCTION app.plan_threshold(target uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(
    (SELECT m.plan_months_without_consent FROM public.mandates m
     WHERE m.creditor_id = c.creditor_id AND m.starts_on <= (now() AT TIME ZONE 'Europe/Paris')::date
       AND (m.ends_on IS NULL OR m.ends_on >= (now() AT TIME ZONE 'Europe/Paris')::date)
     ORDER BY m.starts_on DESC, m.id DESC LIMIT 1),
    (SELECT m.plan_months_without_consent FROM public.mandates m WHERE m.id = c.mandate_id),
    (SELECT substring(s.value #>> '{}' FROM '^[0-9]{1,2}')::integer FROM public.settings s WHERE s.key = 'firm.regles.duration'),
    6)
  FROM public.cases c
  WHERE c.id = target AND (app.actor_kind() = 'SYSTEM' OR app.can_read_case(c.officer_id))
$$;

-- As before (migration 20261207235900_several_directors), with the months of the mandate (app.plan_threshold) instead of
-- the setting of the firm alone.
CREATE OR REPLACE FUNCTION app.ask_plan(target uuid, wanted payment_method, total integer, amounts integer[], dates date[]) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
  plan uuid := app.uuid_v7();
  months integer := cardinality(amounts);
  threshold integer;
  of_director boolean;
  steps plan_step[];
BEGIN
  SELECT * INTO held FROM app.money_case(target);
  IF months NOT BETWEEN 1 AND 60 OR cardinality(dates) <> months OR (SELECT sum(x) FROM unnest(amounts) x) <> total OR EXISTS (SELECT 1 FROM unnest(amounts) x WHERE x <= 0)
    OR dates[1] <= (now() AT TIME ZONE 'Europe/Paris')::date
    OR EXISTS (SELECT 1 FROM generate_subscripts(dates, 1) n WHERE n > 1 AND dates[n] <= dates[n - 1]) THEN
    PERFORM app.refuse('22023');
  END IF;
  threshold := coalesce(app.plan_threshold(target), 6);
  of_director := held.officer_id IS NOT NULL AND app.is_director(held.officer_id);
  steps := CASE WHEN months <= threshold THEN '{}'::plan_step[] WHEN of_director THEN '{CREDITOR}'::plan_step[] ELSE '{COLLECTION_MANAGER,CREDITOR}'::plan_step[] END;
  INSERT INTO public.payment_plans (id, case_id, creditor_id, total_cents, months, method, first_due_on, status, threshold_months, owned_by_director, requested_by, on_behalf_of_id)
  VALUES (plan, target, held.creditor_id, total, months, wanted, dates[1],
    CASE coalesce(steps[1]::text, '') WHEN 'COLLECTION_MANAGER' THEN 'PENDING_MANAGER' WHEN 'CREDITOR' THEN 'WAITING_CREDITOR' ELSE 'WAITING_DEBTOR' END::plan_status,
    threshold, of_director, app.user_id(), app.on_behalf_of());
  INSERT INTO public.plan_approvals (case_id, creditor_id, plan_id, step) SELECT target, held.creditor_id, plan, step FROM unnest(steps || 'DEBTOR'::plan_step) AS step;
  INSERT INTO public.installments (case_id, creditor_id, plan_id, number, due_on, amount_cents)
  SELECT target, held.creditor_id, plan, n, dates[n], amounts[n] FROM generate_subscripts(amounts, 1) n;
  PERFORM app.add_case_event(target, 'PLAN_ASKED', 'Échéancier proposé', months || ' mensualités', 'info', true);
  PERFORM app.log('PLAN_ASKED', 'case', target, jsonb_build_object('count', least(months, 999)));
  RETURN plan;
END
$$;

-- An open plan of a case the person acts on, locked, at the version the screen showed; refused otherwise.
CREATE FUNCTION app.open_plan(target uuid, expected_version integer, OUT case_id uuid, OUT created_at timestamptz, OUT months integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
BEGIN
  SELECT p.id, p.case_id, p.status, p.version, p.created_at, p.months INTO plan
  FROM public.payment_plans p JOIN public.cases c ON c.id = p.case_id
  WHERE p.id = target AND app.can_read_case(c.officer_id);
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  -- Acting on the case, as a payment: the Director on his own cases, the delegated Developer for the Director (question 410).
  PERFORM app.money_case(plan.case_id);
  SELECT p.status, p.version INTO plan.status, plan.version FROM public.payment_plans p WHERE p.id = target FOR UPDATE;
  IF plan.status NOT IN ('PENDING_MANAGER', 'WAITING_CREDITOR', 'WAITING_DEBTOR', 'ACTIVE', 'DEFAULT') OR plan.version <> expected_version THEN
    PERFORM app.refuse('LG409');
  END IF;
  case_id := plan.case_id;
  created_at := plan.created_at;
  months := plan.months;
END
$$;

-- « Annuler le plan » (17/12/2026): an open plan, with a reason; the reminders resume as without a plan.
CREATE FUNCTION app.cancel_plan(target uuid, expected_version integer, why text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
BEGIN
  IF coalesce(length(btrim(why)), 0) NOT BETWEEN 1 AND 500 THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT * INTO plan FROM app.open_plan(target, expected_version);
  UPDATE public.payment_plans p SET status = 'CANCELLED', ended_at = now(), cancelled_by = app.user_id(), cancel_reason = btrim(why), version = p.version + 1
  WHERE p.id = target;
  PERFORM app.add_case_event(plan.case_id, 'PLAN_CANCELLED', 'Échéancier annulé', NULL, 'warning', true);
  PERFORM app.log('PLAN_CANCELLED', 'case', plan.case_id, jsonb_build_object('months', least(plan.months, 999)));
END
$$;

-- « Modifier le plan » (17/12/2026): a new version, asked as any plan (its approvals redone by the months of the mandate),
-- that replaces the open one in the same transaction.
CREATE FUNCTION app.revise_plan(previous uuid, expected_version integer, wanted payment_method, total integer, amounts integer[], dates date[]) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  plan record;
  made uuid;
BEGIN
  SELECT * INTO plan FROM app.open_plan(previous, expected_version);
  UPDATE public.payment_plans p SET status = 'CANCELLED', ended_at = now(), cancelled_by = app.user_id(), cancel_reason = 'Remplacé par une nouvelle version',
    version = p.version + 1
  WHERE p.id = previous;
  made := app.ask_plan(plan.case_id, wanted, total, amounts, dates);
  UPDATE public.payment_plans p SET replaces_id = previous WHERE p.id = made;
  PERFORM app.add_case_event(plan.case_id, 'PLAN_REPLACED', 'Échéancier modifié',
    'Remplace l’échéancier du ' || to_char(plan.created_at AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY'), 'info', true);
  PERFORM app.log('PLAN_REPLACED', 'case', plan.case_id, jsonb_build_object('count', least(cardinality(amounts), 999)));
  RETURN made;
END
$$;

-- What each running plan has received: the payments of its case since the day it was asked (the day as `dayText` reads it,
-- in UTC), cheques returned unpaid apart; they fill the installments in order, as `installmentStates`.
CREATE FUNCTION app.plan_coverage(target uuid) RETURNS TABLE (installment_id uuid, number integer, due_on date, amount_cents integer, unpaid boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  WITH paid AS (
    SELECT coalesce(sum(y.amount_cents), 0) AS cents FROM public.payment_plans p JOIN public.payments y ON y.case_id = p.case_id
    WHERE p.id = target AND y.status <> 'BOUNCED' AND y.received_on >= (p.created_at AT TIME ZONE 'UTC')::date
  )
  SELECT i.id, i.number, i.due_on, i.amount_cents, sum(i.amount_cents) OVER (ORDER BY i.number) > (SELECT cents FROM paid)
  FROM public.installments i WHERE i.plan_id = target
  ORDER BY i.number
$$;

-- Each hour, by the worker: what the plans become (17/12/2026). A running plan with an installment unpaid beyond the
-- tolerance is in default; caught up, it is on track again (question 303); paid, it is done. A plan proposed and not signed
-- within its days expires, and the colleague of the case is told. The creditor reads each step in its space.
CREATE FUNCTION app.follow_plans(OUT defaulted integer, OUT resumed integer, OUT done integer, OUT expired integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today constant date := (now() AT TIME ZONE 'Europe/Paris')::date;
  tolerance constant integer := app.plan_days('plan-tolerance');
  expiry constant integer := app.plan_days('plan-expiry');
  plan record;
  late boolean;
  owing boolean;
  told uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  defaulted := 0;
  resumed := 0;
  done := 0;
  expired := 0;
  FOR plan IN
    SELECT p.id, p.case_id, p.status, p.months FROM public.payment_plans p JOIN public.cases c ON c.id = p.case_id
    WHERE p.status IN ('ACTIVE', 'DEFAULT') AND c.anonymized_at IS NULL
    ORDER BY p.id FOR UPDATE OF p SKIP LOCKED
  LOOP
    SELECT bool_or(k.unpaid), bool_or(k.unpaid AND k.due_on + tolerance < today) INTO owing, late FROM app.plan_coverage(plan.id) k;
    IF NOT coalesce(owing, true) THEN
      UPDATE public.payment_plans p SET status = 'DONE', ended_at = now(), version = p.version + 1 WHERE p.id = plan.id;
      PERFORM app.add_case_event(plan.case_id, 'PLAN_DONE', 'Échéancier terminé', plan.months || ' mensualités payées', 'success', true);
      done := done + 1;
    ELSIF late AND plan.status = 'ACTIVE' THEN
      UPDATE public.payment_plans p SET status = 'DEFAULT', defaulted_at = now(), version = p.version + 1 WHERE p.id = plan.id;
      PERFORM app.add_case_event(plan.case_id, 'PLAN_DEFAULT', 'Échéancier en défaut',
        'Échéance impayée depuis plus de ' || tolerance || ' jours · relances reprises', 'danger', true);
      defaulted := defaulted + 1;
    ELSIF NOT late AND plan.status = 'DEFAULT' THEN
      UPDATE public.payment_plans p SET status = 'ACTIVE', version = p.version + 1 WHERE p.id = plan.id;
      PERFORM app.add_case_event(plan.case_id, 'PLAN_RESUMED', 'Échéancier de nouveau à jour', 'Retard rattrapé · relances suspendues', 'success', true);
      resumed := resumed + 1;
    END IF;
  END LOOP;
  FOR plan IN
    SELECT p.id, p.case_id, p.creditor_id, p.months, c.officer_id FROM public.payment_plans p JOIN public.cases c ON c.id = p.case_id
    WHERE p.status = 'WAITING_DEBTOR' AND p.proposed_at IS NOT NULL AND (p.proposed_at AT TIME ZONE 'Europe/Paris')::date + expiry < today
    ORDER BY p.id FOR UPDATE OF p SKIP LOCKED
  LOOP
    UPDATE public.payment_plans p SET status = 'EXPIRED', ended_at = now(), version = p.version + 1 WHERE p.id = plan.id;
    PERFORM app.add_case_event(plan.case_id, 'PLAN_EXPIRED', 'Échéancier expiré', 'Non signé par le débiteur en ' || expiry || ' jours · relances reprises',
      'warning', true);
    -- Told to the colleague of the case, or to the collection manager for a case without one (as a signature).
    told := coalesce(plan.officer_id, (SELECT m.id FROM public.users m WHERE m.role = 'COLLECTION_MANAGER' AND m.status = 'ACTIVE' LIMIT 1));
    IF told IS NOT NULL THEN
      INSERT INTO public.notifications (user_id, kind, actor_id, target_id, case_id, creditor_id, case_count)
      VALUES (told, 'PLAN_EXPIRED'::text::public.notification_kind, told, told, plan.case_id, plan.creditor_id, 1);
    END IF;
    expired := expired + 1;
  END LOOP;
END
$$;

-- The e-mails of the installments due now (17/12/2026), of the running plans on track only: the reminder from `plan-reminder`
-- days before the date until the day before; the unpaid one from the day after the date until the end of the tolerance.
-- Never one already written for this installment.
CREATE FUNCTION app.installment_notices_due() RETURNS TABLE (installment_id uuid, plan_id uuid, case_id uuid, kind text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  today constant date := (now() AT TIME ZONE 'Europe/Paris')::date;
  tolerance constant integer := app.plan_days('plan-tolerance');
  ahead constant integer := app.plan_days('plan-reminder');
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY
  SELECT k.installment_id, p.id, p.case_id, w.kind
  FROM public.payment_plans p
  JOIN public.cases c ON c.id = p.case_id
  CROSS JOIN LATERAL app.plan_coverage(p.id) k
  CROSS JOIN LATERAL (VALUES
    ('REMINDER', today BETWEEN k.due_on - ahead AND k.due_on - 1),
    ('MISSED', today BETWEEN k.due_on + 1 AND k.due_on + tolerance)) AS w (kind, due)
  WHERE p.status = 'ACTIVE' AND c.closed_on IS NULL AND c.anonymized_at IS NULL AND k.unpaid AND w.due
    AND NOT EXISTS (SELECT 1 FROM public.installment_notices n WHERE n.installment_id = k.installment_id AND n.kind = w.kind)
  ORDER BY p.case_id, k.number;
END
$$;

-- One e-mail of an installment, written by the worker once the rules of the case passed (no suspension, an address): due
-- now still, one at a time per case, within the cap of the debtor (`cap` e-mails from `from_day` to `to_day`), once per
-- installment. The line has no author; its task is the one of every reminder. Null when queued, else why not.
CREATE FUNCTION app.queue_installment_notice(target uuid, wanted text, contact uuid, cap integer, from_day date, to_day date) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  due record;
  person uuid;
  notice uuid;
  line uuid;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' OR wanted NOT IN ('REMINDER', 'MISSED') THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.case_id, d.plan_id, c.creditor_id, c.debtor_id INTO due
  FROM app.installment_notices_due() d JOIN public.cases c ON c.id = d.case_id
  WHERE d.installment_id = target AND d.kind = wanted;
  IF NOT FOUND THEN
    RETURN 'NO_NEXT_INSTALLMENT';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.case_contacts k WHERE k.id = contact AND k.case_id = due.case_id AND k.kind = 'EMAIL' AND k.status <> 'INVALID') THEN
    RETURN 'NO_EMAIL';
  END IF;
  -- The lock of app.sent_contacts: the cap holds against the reminders of the team at the same moment.
  PERFORM pg_advisory_xact_lock(hashtextextended('contacts:' || due.debtor_id::text, 0));
  IF EXISTS (SELECT 1 FROM public.sendings s WHERE s.case_id = due.case_id AND s.channel = 'EMAIL'
      AND (s.status = 'QUEUED' OR (s.status = 'UNCERTAIN' AND s.created_at > now() - interval '48 hours'))) THEN
    RETURN 'REMINDER_PENDING';
  END IF;
  IF (SELECT count(*) FROM public.sendings s JOIN public.cases c ON c.id = s.case_id
      WHERE c.debtor_id = due.debtor_id AND s.status <> 'FAILED' AND s.channel = 'EMAIL'
        AND (coalesce(s.sent_at, s.created_at) AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day) >= cap THEN
    RETURN 'CONTACT_CAP';
  END IF;
  INSERT INTO public.installment_notices (case_id, creditor_id, plan_id, installment_id, kind)
  VALUES (due.case_id, due.creditor_id, due.plan_id, target, wanted)
  ON CONFLICT DO NOTHING RETURNING id INTO notice;
  IF notice IS NULL THEN
    RETURN 'ALREADY_SENT';
  END IF;
  INSERT INTO public.sendings (case_id, creditor_id, channel, template, contact_id)
  VALUES (due.case_id, due.creditor_id, 'EMAIL', CASE wanted WHEN 'REMINDER' THEN 'INSTALLMENT' ELSE 'INSTALLMENT_MISSED' END, contact)
  RETURNING id INTO line;
  UPDATE public.installment_notices n SET sending_id = line WHERE n.id = notice;
  PERFORM app.enqueue('reminders', 'case-reminder', jsonb_build_object('sending', line, 'case', due.case_id, 'installment', target), 'sending:' || line::text, NULL);
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION app.plan_days(text), app.plan_threshold(uuid), app.open_plan(uuid, integer), app.cancel_plan(uuid, integer, text),
  app.revise_plan(uuid, integer, payment_method, integer, integer[], date[]), app.plan_coverage(uuid), app.follow_plans(), app.installment_notices_due(),
  app.queue_installment_notice(uuid, text, uuid, integer, date, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.plan_threshold(uuid), app.cancel_plan(uuid, integer, text), app.revise_plan(uuid, integer, payment_method, integer, integer[], date[])
  TO legarec_staff;
GRANT EXECUTE ON FUNCTION app.follow_plans(), app.installment_notices_due(), app.queue_installment_notice(uuid, text, uuid, integer, date, date) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- ---------------------------------------------------------------- Retention

-- The reason of a cancellation is erased with the case (a trigger, as app.forget_plan_signatures()).
CREATE FUNCTION app.forget_plan_reasons() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.payment_plans SET cancel_reason = NULL WHERE case_id = NEW.id AND cancel_reason IS NOT NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER cases_forget_plan_reasons AFTER UPDATE OF anonymized_at ON cases
  FOR EACH ROW WHEN (OLD.anonymized_at IS NULL AND NEW.anonymized_at IS NOT NULL) EXECUTE FUNCTION app.forget_plan_reasons();
