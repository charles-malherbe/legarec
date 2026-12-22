-- « Chercher le numéro par SIRET » in the tab « Contacts » of a debtor (request of the user, 22/12/2026): Société Contacts
-- looks for the phones and e-mails of one establishment on the web, when a colleague clicks. Each search counts in the
-- subscription of the firm: one per SIRET in thirty days.
CREATE TABLE company_contact_searches (
  siret text PRIMARY KEY CHECK (siret ~ '^[0-9]{14}$'),
  asked_at timestamptz(3) NOT NULL DEFAULT now(),
  -- The search at the provider, read again until it ends: a second run never asks for another one.
  request integer,
  -- Null while it runs.
  outcome text CHECK (outcome IN ('READ', 'FAILED')),
  -- Five at most of each, checked by the worker; proposals only, nothing enters the case without « Ajouter ».
  emails text[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails) <= 5),
  phones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(phones) <= 5)
);
CREATE INDEX company_contact_searches_asked ON company_contact_searches (asked_at);
CALL app.secure('company_contact_searches');
-- Seen by whoever reads a case with that SIRET: the policies of the cases decide.
CREATE POLICY staff_read ON company_contact_searches FOR SELECT TO legarec_staff USING (siret IN (SELECT c.debtor_siret FROM public.cases c));
CREATE POLICY worker_all ON company_contact_searches TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (siret, asked_at, outcome, emails, phones) ON company_contact_searches TO legarec_staff;
GRANT SELECT (siret, asked_at, request, outcome, emails, phones), INSERT (siret, asked_at, request, outcome, emails, phones),
  UPDATE (asked_at, request, outcome, emails, phones), DELETE ON company_contact_searches TO legarec_worker;
