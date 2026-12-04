-- « Rapports mensuels » of the portal (lot P): the statement of each calendar month, as 20261205103000_statement_pdfs writes
-- it, listed for the creditor with the day it becomes available, the reporting day of its mandate in force
-- (« Reporting : mensuel, le 5 »). A creditor reads nothing of its mandates: this function gives it that day, and the first
-- day of its first mandate (no report before it), never more.

GRANT SELECT (reporting_day) ON mandates TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.creditor_reporting(today date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  own uuid := app.partner_creditor();
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'CREDITOR' OR own IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN jsonb_build_object(
    'day', (SELECT m.reporting_day FROM public.mandates m WHERE m.creditor_id = own AND m.starts_on <= today AND (m.ends_on IS NULL OR m.ends_on > today)
      ORDER BY m.starts_on DESC LIMIT 1),
    'since', (SELECT min(m.starts_on) FROM public.mandates m WHERE m.creditor_id = own));
END
$$;
REVOKE ALL ON FUNCTION app.creditor_reporting(date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.creditor_reporting(date) TO legarec_partner;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
