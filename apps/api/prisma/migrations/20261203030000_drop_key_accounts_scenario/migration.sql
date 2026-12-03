-- The "Grands comptes" reminder scenario is withdrawn (decision of 03/12/2026): a mandate or a case that had it
-- follows the standard business scenario. An enum value cannot be dropped, so the type is rebuilt.
ALTER TYPE scenario_code RENAME TO scenario_code_old;
CREATE TYPE scenario_code AS ENUM ('BUSINESS', 'CONSUMER');
ALTER TABLE mandates ALTER COLUMN scenario TYPE scenario_code
  USING (CASE scenario::text WHEN 'KEY_ACCOUNTS' THEN 'BUSINESS' ELSE scenario::text END)::scenario_code;
ALTER TABLE cases ALTER COLUMN scenario TYPE scenario_code
  USING (CASE scenario::text WHEN 'KEY_ACCOUNTS' THEN 'BUSINESS' ELSE scenario::text END)::scenario_code;
DROP TYPE scenario_code_old;
