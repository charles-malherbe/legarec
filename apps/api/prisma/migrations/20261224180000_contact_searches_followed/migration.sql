-- « Contacts proposés ne fonctionne pas » (24/12/2026): a search that lasted more than a few minutes at Société Contacts was
-- read again an hour later only, then given up at once, though it had been counted in the subscription. The worker now
-- reads the searches under way every two minutes, and says why one failed.
ALTER TABLE company_contact_searches ADD COLUMN failure text CHECK (failure IN ('KEY', 'SUBSCRIPTION', 'QUOTA', 'PROVIDER', 'SLOW'));
GRANT SELECT (failure) ON company_contact_searches TO legarec_staff;
GRANT SELECT (failure), INSERT (failure), UPDATE (failure) ON company_contact_searches TO legarec_worker;

-- Those given up while the provider was still working: read again, never asked nor counted again.
ALTER TABLE company_contact_searches NO FORCE ROW LEVEL SECURITY;
UPDATE company_contact_searches SET outcome = NULL WHERE outcome = 'FAILED' AND request IS NOT NULL;
ALTER TABLE company_contact_searches FORCE ROW LEVEL SECURITY;
