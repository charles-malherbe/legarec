-- Scheduled reports of the screen « Rapports » (lot U, question 203 lifted by the sendings of lots Q and R). A report says
-- how often it leaves and to whom; the recipients are members of the team only (prudent option, question 251): the
-- figures and the CSV attached name the officers and nothing of a debtor, and each recipient receives them as their own
-- rights read them, never more. The Director and the manager set them; a recipient reads the ones they receive, which
-- the task sent in their name needs.

CREATE TYPE report_frequency AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY');

CREATE TABLE scheduled_reports (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 80 AND title !~ '[\r\n]'),
  frequency report_frequency NOT NULL,
  recipients uuid[] NOT NULL CHECK (cardinality(recipients) BETWEEN 1 AND 20 AND array_position(recipients, NULL) IS NULL),
  active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  -- The day it was last queued; a new report waits for its next day rather than leaving at once.
  last_run_on date NOT NULL DEFAULT ((now() AT TIME ZONE 'Europe/Paris')::date)
);

CALL app.secure('scheduled_reports');
CREATE POLICY steer ON scheduled_reports TO legarec_staff
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER'))
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER'));
CREATE POLICY recipient_read ON scheduled_reports FOR SELECT TO legarec_staff USING ((SELECT app.user_id()) = ANY (recipients));
GRANT SELECT (id, title, frequency, recipients, active, created_by, created_at, updated_at, last_run_on), INSERT (title, frequency, recipients, active),
  UPDATE (title, frequency, recipients, active, updated_at) ON scheduled_reports TO legarec_staff;

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT, UPDATE (last_run_on) ON scheduled_reports TO legarec_definer;
CREATE POLICY definer_queue ON scheduled_reports TO legarec_definer USING (true) WITH CHECK (true);
SET LOCAL ROLE legarec_definer;

-- Run by the clock of the worker, from 8:00 in Paris: each active report whose day it is (Monday; the 1st of the month;
-- the 1st of a quarter) is queued once that day, one task per recipient still active in the team, written in their own
-- name so that the worker reads the figures with their rights. The figures stop the day before (`until`). `at` lets the
-- tests choose the day; the worker gives none.
CREATE FUNCTION app.queue_scheduled_reports(at timestamptz DEFAULT now()) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  local timestamp := at AT TIME ZONE 'Europe/Paris';
  today date := (at AT TIME ZONE 'Europe/Paris')::date;
  queued integer := 0;
  added integer;
  report record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF local::time < time '08:00' THEN
    RETURN 0;
  END IF;
  FOR report IN
    SELECT r.id, r.recipients FROM public.scheduled_reports r
    WHERE r.active AND r.last_run_on < today
      AND CASE r.frequency
        WHEN 'WEEKLY' THEN extract(isodow FROM today) = 1
        WHEN 'MONTHLY' THEN extract(day FROM today) = 1
        WHEN 'QUARTERLY' THEN extract(day FROM today) = 1 AND extract(month FROM today) IN (1, 4, 7, 10)
      END
    ORDER BY r.id FOR UPDATE SKIP LOCKED
  LOOP
    UPDATE public.scheduled_reports SET last_run_on = today WHERE id = report.id;
    INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
    SELECT app.uuid_v7(), 'email', 'scheduled-report', jsonb_build_object('report', report.id, 'until', (today - 1)::text), 'STAFF', u.id
    FROM public.users u
    WHERE u.id = ANY (report.recipients) AND u.status = 'ACTIVE' AND u.role IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER');
    GET DIAGNOSTICS added = ROW_COUNT;
    queued := queued + added;
  END LOOP;
  RETURN queued;
END
$$;

GRANT EXECUTE ON FUNCTION app.queue_scheduled_reports(timestamptz) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
