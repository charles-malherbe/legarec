-- The next migration (20261217200000_invoice_statuses) rewrites every invoice already there: its status, and a reference
-- of its own before the column becomes NOT NULL. Under the policies forced on the owner it only saw the invoices of no
-- case at all, and production refused it (17/12/2026: « column "reference" of relation "case_invoices" contains null
-- values »). The owner reads the invoices and the plans past their policies for that one migration; the next one forces
-- them again (20261217200100_invoices_secured_again), as 20261213170000_drop_unused_secrets did for the vault.
ALTER TABLE case_invoices NO FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_plans NO FORCE ROW LEVEL SECURITY;
