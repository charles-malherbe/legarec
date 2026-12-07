-- « Votre rapport mensuel est disponible » (proposition 13 of 07/12/2026, question 259): on the reporting day of the
-- mandate in force (« Reporting : mensuel, le 5 »), from 8:00, one notice to each active account of the creditor, without
-- any attachment nor any debtor named; the report itself waits in « Relevés et rapports » of its space (lot P). The clock
-- notes the month told: a notice leaves once, even when the clock missed the day. A task names the month by its first
-- day: a payload carries identifiers and days only.

-- The first day of the last month whose notice was queued; written by the clock alone.
ALTER TABLE creditors ADD COLUMN report_notice_month date;
-- No notice out of the blue on the day this arrives: a report already available is noted as told.
UPDATE creditors c SET report_notice_month = (date_trunc('month', now() AT TIME ZONE 'Europe/Paris') - interval '1 month')::date
WHERE extract(day FROM now() AT TIME ZONE 'Europe/Paris') >= (
  SELECT m.reporting_day FROM mandates m
  WHERE m.creditor_id = c.id AND m.starts_on <= (now() AT TIME ZONE 'Europe/Paris')::date
    AND (m.ends_on IS NULL OR m.ends_on > (now() AT TIME ZONE 'Europe/Paris')::date)
  ORDER BY m.starts_on DESC LIMIT 1);

GRANT SELECT (report_notice_month), UPDATE (report_notice_month) ON creditors TO legarec_definer;
-- That column alone, by its grant.
CREATE POLICY definer_report_notice ON creditors FOR UPDATE TO legarec_definer USING (true) WITH CHECK (true);

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.queue_report_notices(at timestamptz DEFAULT now()) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  local timestamp := at AT TIME ZONE 'Europe/Paris';
  today date := (at AT TIME ZONE 'Europe/Paris')::date;
  -- The month reported: the one before.
  reported date := (date_trunc('month', at AT TIME ZONE 'Europe/Paris') - interval '1 month')::date;
  queued integer := 0;
  added integer;
  creditor record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF local::time < time '08:00' THEN
    RETURN 0;
  END IF;
  FOR creditor IN
    SELECT c.id FROM public.creditors c
    WHERE c.status = 'ACTIVE' AND c.portal_enabled
      AND (c.report_notice_month IS NULL OR c.report_notice_month < reported)
      -- The reporting day of the mandate in force has come; without a mandate in force, no notice.
      AND extract(day FROM today) >= (
        SELECT m.reporting_day FROM public.mandates m
        WHERE m.creditor_id = c.id AND m.starts_on <= today AND (m.ends_on IS NULL OR m.ends_on > today)
        ORDER BY m.starts_on DESC LIMIT 1)
    ORDER BY c.id FOR UPDATE OF c SKIP LOCKED
  LOOP
    UPDATE public.creditors SET report_notice_month = reported WHERE id = creditor.id;
    -- No report for a month ended before the first mandate (`monthlyReports`): noted, never told.
    IF (reported + interval '1 month')::date > (SELECT min(m.starts_on) FROM public.mandates m WHERE m.creditor_id = creditor.id) THEN
      INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
      SELECT app.uuid_v7(), 'email', 'report-notice', jsonb_build_object('month', reported::text), 'CREDITOR', u.id
      FROM public.users u
      WHERE u.creditor_id = creditor.id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE';
      GET DIAGNOSTICS added = ROW_COUNT;
      queued := queued + added;
    END IF;
  END LOOP;
  RETURN queued;
END
$$;
REVOKE ALL ON FUNCTION app.queue_report_notices(timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.queue_report_notices(timestamptz) TO legarec_worker;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
