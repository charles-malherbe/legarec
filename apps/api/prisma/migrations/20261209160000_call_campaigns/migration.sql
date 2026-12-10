-- Campaigns of calls (question 242, answered on 07/12/2026: « prévoir des campagnes d'appels nommées »).
--
-- A campaign is a name and who it gathers: the open cases whose oldest invoice unpaid is late by `min_days_late` days at
-- least, of one creditor if `creditor_id` is given, for `min_amount_cents` at least of principal still due if given. The
-- page Appels reads them in the queue, after what the day asks (calls missed, planned, promises not kept), with the same
-- rules: the cases one acts on, the caps of contact, the collective procedures, the first letter sent. Nothing leaves
-- from here: 3CX places the calls.
--
-- Created and archived by the Director and the Responsable du recouvrement; read by whoever calls (claims officers
-- included). Never erased: an archived campaign is no longer offered, and may be taken back.

CREATE TABLE call_campaigns (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60 AND name !~ '[\r\n]' AND name = btrim(name)),
  min_days_late integer NOT NULL CHECK (min_days_late BETWEEN 0 AND 3650),
  min_amount_cents bigint CHECK (min_amount_cents BETWEEN 1 AND 2000000000),
  creditor_id uuid REFERENCES creditors (id),
  created_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  archived_at timestamptz(3)
);
-- Two campaigns offered at once never share a name.
CREATE UNIQUE INDEX call_campaigns_name ON call_campaigns (lower(name)) WHERE archived_at IS NULL;

CALL app.secure('call_campaigns');
CREATE POLICY staff_read ON call_campaigns FOR SELECT TO legarec_staff
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER'));
CREATE POLICY steer_add ON call_campaigns FOR INSERT TO legarec_staff
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') AND created_by = (SELECT app.user_id()) AND archived_at IS NULL);
CREATE POLICY steer_archive ON call_campaigns FOR UPDATE TO legarec_staff
  USING ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER'))
  WITH CHECK ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER'));
GRANT SELECT (id, name, min_days_late, min_amount_cents, creditor_id, created_by, created_at, archived_at),
  INSERT (name, min_days_late, min_amount_cents, creditor_id), UPDATE (archived_at) ON call_campaigns TO legarec_staff;
