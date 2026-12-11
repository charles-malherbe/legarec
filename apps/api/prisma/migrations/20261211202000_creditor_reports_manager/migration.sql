-- Question 431 (answer of 11/12/2026): the written report to a creditor is written and sent by the Director, and by the
-- Responsable du recouvrement under the administrative delegation; never by the Developer, whatever his delegation.
CREATE FUNCTION app.writes_creditor_reports() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT app.staff_role() = 'DIRECTOR' OR (app.staff_role() = 'COLLECTION_MANAGER' AND app.has_delegation('ADMINISTRATIVE'))
$$;
REVOKE ALL ON FUNCTION app.writes_creditor_reports() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.writes_creditor_reports() TO legarec_staff, legarec_worker;
DROP POLICY director_read ON creditor_reports;
DROP POLICY director_add ON creditor_reports;
DROP POLICY director_write ON creditor_reports;
CREATE POLICY writer_read ON creditor_reports FOR SELECT TO legarec_staff USING ((SELECT app.writes_creditor_reports()));
CREATE POLICY writer_add ON creditor_reports FOR INSERT TO legarec_staff WITH CHECK ((SELECT app.writes_creditor_reports()));
CREATE POLICY writer_write ON creditor_reports FOR UPDATE TO legarec_staff
  USING ((SELECT app.writes_creditor_reports()) AND status = 'DRAFT') WITH CHECK ((SELECT app.writes_creditor_reports()));

-- Question 430 (answer of 11/12/2026): once sent, the written report is announced to every active account of the creditor
-- by « Votre rapport mensuel est disponible » (the e-mail of proposition 13: no figure, no name, the way to « Relevés et
-- rapports »). Queued in the transaction of the sending, by whoever sent it this very transaction; one per account.
GRANT EXECUTE ON FUNCTION app.writes_creditor_reports() TO legarec_definer;
GRANT SELECT (id, creditor_id, month, status, sent_by, sent_at) ON creditor_reports TO legarec_definer;
CREATE POLICY definer_read ON creditor_reports FOR SELECT TO legarec_definer USING (true);
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.queue_written_report_notices(target uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  sent record;
  queued integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR NOT app.writes_creditor_reports() THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Sent now, by the caller: nobody announces a report twice nor someone else's.
  SELECT r.creditor_id, r.month INTO sent FROM public.creditor_reports r
  WHERE r.id = target AND r.status = 'SENT' AND r.sent_by = app.user_id() AND r.sent_at = now()::timestamptz(3);
  IF NOT FOUND THEN
    PERFORM app.refuse('42501');
  END IF;
  INSERT INTO public.outbox (id, queue, name, payload, actor_kind, actor_id)
  SELECT app.uuid_v7(), 'email', 'report-notice', jsonb_build_object('month', sent.month::text), 'CREDITOR', u.id
  FROM public.users u JOIN public.creditors c ON c.id = u.creditor_id
  WHERE u.creditor_id = sent.creditor_id AND u.role = 'CREDITOR' AND u.status = 'ACTIVE' AND c.status = 'ACTIVE' AND c.portal_enabled;
  GET DIAGNOSTICS queued = ROW_COUNT;
  RETURN queued;
END
$$;
REVOKE ALL ON FUNCTION app.queue_written_report_notices(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.queue_written_report_notices(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
