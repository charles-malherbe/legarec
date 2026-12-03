-- SIRET of the head office of a creditor (03/12/2026): shown under its name in the list. Optional, as those created
-- before it; when given, 14 digits starting with the SIREN.
ALTER TABLE creditors
  ADD COLUMN siret text CHECK (siret ~ '^[0-9]{14}$' AND left(siret, 9) = siren);
GRANT SELECT (siret), INSERT (siret), UPDATE (siret) ON creditors TO legarec_staff;
