-- The consultation of the payment space noted in the case (question 349, answer of the user, 07/12/2026): « Espace
-- consulté le … » in the history of each open case of the debtor who signs in with their access code. Once a day at most
-- (the first sign-in of the day, Paris time), for the team only: never shown to the creditor. No pixel, no tracked link:
-- only the sign-in the payment space already knows. Announced on the page Confidentialité.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- For the debtor just signed in; returns how many cases it was noted in.
CREATE FUNCTION app.note_debtor_visit() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  noted integer;
  since timestamptz := date_trunc('day', now() AT TIME ZONE 'Europe/Paris') AT TIME ZONE 'Europe/Paris';
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Two sign-ins at the same time note once.
  PERFORM pg_advisory_xact_lock(hashtextextended('debtor-visit:' || app.debtor_id()::text, 0));
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_label, visible_to_creditor)
  SELECT c.id, c.creditor_id, 'DEBTOR_SPACE_VISIT',
    'Espace consulté le ' || to_char(now() AT TIME ZONE 'Europe/Paris', 'DD/MM/YYYY "à" HH24:MI'),
    'Le débiteur s’est connecté à l’espace de paiement avec son code d’accès.', 'info', 'DEBTOR', 'débiteur', false
  FROM public.cases c
  WHERE c.debtor_id = app.debtor_id() AND c.first_letter_on IS NOT NULL AND c.closed_on IS NULL
    AND NOT EXISTS (SELECT 1 FROM public.case_events e WHERE e.case_id = c.id AND e.kind = 'DEBTOR_SPACE_VISIT' AND e.occurred_at >= since);
  GET DIAGNOSTICS noted = ROW_COUNT;
  RETURN noted;
END
$$;
REVOKE ALL ON FUNCTION app.note_debtor_visit() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.note_debtor_visit() TO legarec_debtor;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
