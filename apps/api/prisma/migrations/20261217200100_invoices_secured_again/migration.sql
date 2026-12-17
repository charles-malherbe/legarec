-- The invoices and the plans rewritten whole by 20261217200000_invoice_statuses: their policies bind the owner again.
ALTER TABLE case_invoices FORCE ROW LEVEL SECURITY;
ALTER TABLE payment_plans FORCE ROW LEVEL SECURITY;
