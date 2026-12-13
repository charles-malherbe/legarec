-- « Importer depuis MySendingBox » says where it stands (request of the user, 13/12/2026: « /documents/courriers : récupéré
-- les courriers déjà envoyés »). Each import asked is a row here: written by the request (asked), then by the worker in
-- the name of who asked (running, with what it read so far; done, with its counts; or failed, with the code of the
-- failure), and shown on Documents › Suivi des courriers. Counts and codes only: neither a name nor an address.

CREATE TYPE letter_import_run_status AS ENUM ('ASKED', 'RUNNING', 'DONE', 'FAILED');

CREATE TABLE letter_import_runs (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  -- Letters sent from that day.
  since date NOT NULL,
  status letter_import_run_status NOT NULL DEFAULT 'ASKED',
  -- The code of the failure (NO_PROVIDER_KEY, PROVIDER_KEY_REFUSED…), never what MySendingBox answered.
  failure text CHECK (failure ~ '^[A-Z_]{1,40}$'),
  -- Letters read at MySendingBox (live, on paper, not sent by Legarec), new ones among them, and those matched by the import.
  read_count integer NOT NULL DEFAULT 0 CHECK (read_count >= 0),
  added_count integer NOT NULL DEFAULT 0 CHECK (added_count >= 0 AND added_count <= read_count),
  matched_count integer NOT NULL DEFAULT 0 CHECK (matched_count >= 0 AND matched_count <= added_count),
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  asked_at timestamptz(3) NOT NULL DEFAULT now(),
  finished_at timestamptz(3),
  CONSTRAINT letter_import_runs_failure CHECK ((status = 'FAILED') = (failure IS NOT NULL)),
  CONSTRAINT letter_import_runs_finished CHECK ((status IN ('DONE', 'FAILED')) = (finished_at IS NOT NULL))
);
CREATE INDEX letter_import_runs_asked ON letter_import_runs (asked_at DESC);

-- Read by whoever may import (the Director, the manager, the Developer for the Director under the administrative
-- delegation), as the letters themselves. Added by the request, in the name of who asks; then followed by the worker in
-- that same name, forward only: an import done or failed stays as it ended.
CALL app.secure('letter_import_runs');
CREATE POLICY staff_read ON letter_import_runs FOR SELECT TO legarec_staff USING (
  (SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)));
CREATE POLICY staff_add ON letter_import_runs FOR INSERT TO legarec_staff WITH CHECK (
  ((SELECT app.staff_role()) IN ('DIRECTOR', 'COLLECTION_MANAGER') OR (SELECT app.reads_as_delegate(NULL)))
  AND status = 'ASKED' AND asked_by = (SELECT app.user_id()));
CREATE POLICY staff_follow ON letter_import_runs FOR UPDATE TO legarec_staff
  USING (asked_by = (SELECT app.user_id()) AND status IN ('ASKED', 'RUNNING'))
  WITH CHECK (asked_by = (SELECT app.user_id()));
GRANT SELECT (id, since, status, failure, read_count, added_count, matched_count, asked_by, asked_at, finished_at) ON letter_import_runs TO legarec_staff;
GRANT INSERT (since) ON letter_import_runs TO legarec_staff;
GRANT UPDATE (status, failure, read_count, added_count, matched_count, finished_at) ON letter_import_runs TO legarec_staff;

-- The purge of the night: 6 months after it was asked, as the letters nobody matched.
CREATE POLICY retention_read ON letter_import_runs FOR SELECT TO legarec_retention USING (true);
CREATE POLICY retention_purge ON letter_import_runs FOR DELETE TO legarec_retention USING (asked_at < now() - interval '6 months');
GRANT SELECT (asked_at), DELETE ON letter_import_runs TO legarec_retention;

-- In production, the import reads the account itself from now on, whatever « Mode du serveur » of the letters says: the
-- letters made up while it read nothing else, and that nobody matched, go.
DELETE FROM letter_imports WHERE simulated AND status <> 'MATCHED';
