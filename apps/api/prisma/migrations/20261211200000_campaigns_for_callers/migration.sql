-- Question 427 (answer of 11/12/2026): every collaborator who calls (Director, Responsable du recouvrement, Gestionnaire
-- de créances) creates and archives the call campaigns, not only the Director and the Responsable.
DROP POLICY steer_add ON call_campaigns;
DROP POLICY steer_archive ON call_campaigns;
CREATE POLICY caller_add ON call_campaigns FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') AND created_by = (SELECT app.user_id()) AND archived_at IS NULL);
CREATE POLICY caller_archive ON call_campaigns FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'))
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
