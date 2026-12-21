-- « Suspendre à la demande du créancier » (21/12/2026): whoever acts on a case holds its reminders, with one reason of a
-- closed list (HOLD_REASONS, packages/contracts), checked again here since the history never takes a text typed. « Reprendre
-- le recouvrement » gives the case back the status it had. A dispute noted meanwhile wins; once lifted, the case is held
-- again. Any other change of status (litigation, settled…) ends the hold.
ALTER TABLE cases ADD COLUMN status_before_hold case_status;
GRANT SELECT (status_before_hold), UPDATE (status_before_hold) ON cases TO legarec_definer;

CREATE FUNCTION app.end_hold() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status NOT IN ('ON_HOLD', 'DISPUTE') THEN
    NEW.status_before_hold := NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER end_hold BEFORE UPDATE OF status ON cases FOR EACH ROW EXECUTE FUNCTION app.end_hold();

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.hold_case(wanted uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF reason IS NULL OR reason NOT IN ('Négociation directe avec le débiteur', 'Geste commercial en cours', 'Vérification par le créancier', 'Autre demande du créancier') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.closed_on, c.anonymized_at, app.can_act_on_case(c.officer_id) AS may INTO held
  FROM public.cases c
  WHERE c.id = wanted
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF held.closed_on IS NOT NULL OR held.anonymized_at IS NOT NULL OR held.status IN ('ON_HOLD', 'DISPUTE', 'LITIGATION', 'SETTLED', 'LOST') THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.cases c SET status = 'ON_HOLD', status_before_hold = held.status, version = c.version + 1 WHERE c.id = held.id;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (held.id, held.creditor_id, 'CASE_HELD', 'Dossier suspendu à la demande du créancier', reason, 'warning', app.actor_kind(), app.actor_id(),
    app.actor_label(), app.on_behalf_of());
END
$$;

CREATE FUNCTION app.resume_case(wanted uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.status_before_hold, c.closed_on, c.anonymized_at, app.can_act_on_case(c.officer_id) AS may INTO held
  FROM public.cases c
  WHERE c.id = wanted
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  IF held.closed_on IS NOT NULL OR held.anonymized_at IS NOT NULL OR held.status <> 'ON_HOLD' THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.cases c SET status = coalesce(held.status_before_hold, 'REMINDER'), version = c.version + 1 WHERE c.id = held.id;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (held.id, held.creditor_id, 'CASE_RESUMED', 'Recouvrement repris', 'success', app.actor_kind(), app.actor_id(), app.actor_label(),
    app.on_behalf_of());
END
$$;
REVOKE ALL ON FUNCTION app.hold_case(uuid, text), app.resume_case(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.hold_case(uuid, text), app.resume_case(uuid) TO legarec_staff;

-- As before; a case held before its dispute is held again, and the history says « Contestation ».
CREATE OR REPLACE FUNCTION app.lift_dispute(wanted uuid, reason text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  held record;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF reason IS NULL OR reason NOT IN ('Contestation non fondée', 'Avoir reçu du créancier', 'Accord trouvé avec le débiteur') THEN
    PERFORM app.refuse('22023');
  END IF;
  SELECT c.id, c.creditor_id, c.status, c.status_before_hold, c.closed_on, c.anonymized_at, app.can_act_on_case(c.officer_id) AS may INTO held
  FROM public.cases c
  WHERE c.id = wanted
  FOR UPDATE OF c;
  IF NOT FOUND OR NOT held.may THEN
    PERFORM app.refuse('42501');
  END IF;
  -- Closed, anonymized, or no longer in dispute since the confirmation: nothing is done.
  IF held.closed_on IS NOT NULL OR held.anonymized_at IS NOT NULL OR held.status <> 'DISPUTE' THEN
    PERFORM app.refuse('LG409');
  END IF;
  UPDATE public.cases c SET status = CASE WHEN held.status_before_hold IS NULL THEN 'REMINDER' ELSE 'ON_HOLD' END::case_status, version = c.version + 1 WHERE c.id = held.id;
  INSERT INTO public.case_events (case_id, creditor_id, kind, title, detail, tone, actor_kind, actor_id, actor_label, on_behalf_of_id)
  VALUES (held.id, held.creditor_id, 'DISPUTE_LIFTED', 'Contestation levée', reason, 'success', app.actor_kind(), app.actor_id(), app.actor_label(),
    app.on_behalf_of());
END
$$;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
