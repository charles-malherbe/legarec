-- The "Exécution forcée" litigation stage is withdrawn (decision of 03/12/2026): the follow-up goes from the enforceable
-- title to closing. A file at that stage goes back to the enforceable title, from where it can be closed; its day of title
-- and the history of the case are kept. An enum value cannot be dropped, so the type is rebuilt. The rules of the stages
-- (app.litigation_rules) read the order of the type and need no change.
ALTER TABLE litigation_files DISABLE TRIGGER litigation_rules;
ALTER TABLE litigation_files ALTER COLUMN stage DROP DEFAULT;
ALTER TYPE litigation_stage RENAME TO litigation_stage_old;
CREATE TYPE litigation_stage AS ENUM ('FORMAL_NOTICE', 'PAYMENT_ORDER', 'ENFORCEABLE_TITLE', 'CLOSED');
ALTER TABLE litigation_files ALTER COLUMN stage TYPE litigation_stage
  USING (CASE stage::text WHEN 'ENFORCEMENT' THEN 'ENFORCEABLE_TITLE' ELSE stage::text END)::litigation_stage;
ALTER TABLE litigation_files ALTER COLUMN stage SET DEFAULT 'FORMAL_NOTICE';
DROP TYPE litigation_stage_old;
ALTER TABLE litigation_files ENABLE TRIGGER litigation_rules;
