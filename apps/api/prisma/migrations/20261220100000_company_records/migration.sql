-- What the register of companies (Sirene and RNE, API Recherche d'entreprises) says of the company debtors and of the
-- creditors (request of the user, 19/12/2026, « champs d'enrichissement »): state and closing day, head office, managers,
-- activity, workforce, size. The worker asks it with the SIREN alone, then again every month; nothing typed by the firm
-- is ever replaced. Individuals and sole traders among the debtors are never asked; no birth date is read nor kept.
CREATE TABLE company_records (
  siren text PRIMARY KEY CHECK (siren ~ '^[0-9]{9}$'),
  checked_at timestamptz(3) NOT NULL DEFAULT now(),
  -- False when the register does not know the SIREN: kept, so that it is not asked again before a month.
  found boolean NOT NULL,
  name text CHECK (char_length(btrim(name)) BETWEEN 1 AND 300 AND name !~ '[[:cntrl:]]'),
  active boolean,
  ceased_on date,
  created_on date,
  legal_category text CHECK (legal_category ~ '^[0-9]{4}$'),
  activity text CHECK (activity ~ '^[0-9]{2}\.[0-9]{2}[A-Z]$'),
  workforce text CHECK (workforce ~ '^[0-9]{2}$'),
  size text CHECK (size IN ('PME', 'ETI', 'GE')),
  -- The head office.
  siret text CHECK (siret ~ '^[0-9]{14}$' AND left(siret, 9) = siren),
  street text CHECK (char_length(btrim(street)) BETWEEN 1 AND 300 AND street !~ '[[:cntrl:]]'),
  postal_code text CHECK (postal_code ~ '^[0-9]{5}$'),
  city text CHECK (char_length(btrim(city)) BETWEEN 1 AND 200 AND city !~ '[[:cntrl:]]'),
  -- [{ name, role }], for a company debtor only: a list of the API, checked by Zod when it is read.
  managers jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(managers) = 'array' AND jsonb_array_length(managers) <= 10),
  CONSTRAINT company_records_found CHECK (CASE WHEN found THEN name IS NOT NULL AND active IS NOT NULL ELSE name IS NULL AND active IS NULL END),
  CONSTRAINT company_records_ceased CHECK (ceased_on IS NULL OR NOT active)
);
CREATE INDEX company_records_checked ON company_records (checked_at);

CALL app.secure('company_records');
-- Seen by whoever reads a debtor or a creditor with that SIREN: their own policies decide. A debtor anonymized has no
-- SIREN left: its record is out of reach at once, and deleted by the next sweep.
CREATE POLICY staff_read ON company_records FOR SELECT TO legarec_staff
  USING (siren IN (SELECT d.siren FROM public.debtors d) OR siren IN (SELECT k.siren FROM public.creditors k));
CREATE POLICY worker_all ON company_records TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (siren, checked_at, found, name, active, ceased_on, created_on, legal_category, activity, workforce, size, siret, street, postal_code,
  city, managers) ON company_records TO legarec_staff;
GRANT SELECT (siren, checked_at, found, name, active, ceased_on, created_on, legal_category, activity, workforce, size, siret, street, postal_code,
  city, managers),
  INSERT (siren, checked_at, found, name, active, ceased_on, created_on, legal_category, activity, workforce, size, siret, street, postal_code, city,
  managers),
  UPDATE (checked_at, found, name, active, ceased_on, created_on, legal_category, activity, workforce, size, siret, street, postal_code, city,
  managers),
  DELETE ON company_records TO legarec_worker;
