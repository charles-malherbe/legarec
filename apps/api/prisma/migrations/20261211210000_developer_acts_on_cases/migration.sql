-- Question 410 (answer of 11/12/2026): the Developer under the administrative delegation acts on the cases he reads for
-- the Director, as the Responsable du recouvrement does (cases without an officer, of the claims officers and of the
-- manager; never a case of a Director): reminders, notes, calls, messages, payment plans, payments. Every action is noted
-- on behalf of the Director (app.on_behalf_of(), set by the route that let him in). Never the bank accounts of the
-- creditors, never the erasure of a debtor (question 248): those rules do not change.
CREATE OR REPLACE FUNCTION app.can_act_on_case(officer uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT coalesce(CASE (SELECT app.staff_role())
    WHEN 'DIRECTOR' THEN officer = app.user_id()
    WHEN 'DEVELOPER' THEN app.reads_as_delegate(officer)
    ELSE app.can_read_case(officer)
  END, false)
$$;

-- The numbers that said STOP: read by whoever sends an SMS, the delegated Developer now too.
DROP POLICY staff_read ON phone_opt_outs;
CREATE POLICY staff_read ON phone_opt_outs FOR SELECT TO legarec_staff
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR (SELECT app.reads_as_delegate(NULL)));

-- Whether a case exists: told to the delegated Developer too, who now acts on cases.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE OR REPLACE FUNCTION app.case_exists(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT coalesce(app.staff_role() IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR app.reads_as_delegate(NULL), false)
    AND EXISTS (SELECT 1 FROM public.cases c WHERE c.id = target)
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
