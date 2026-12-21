-- « Suspendu à la demande du créancier » (proposal accepted by the user, 21/12/2026, DECISIONS.md). Added alone: PostgreSQL
-- uses a new value from the next migration on only.
ALTER TYPE case_status ADD VALUE 'ON_HOLD' AFTER 'DISPUTE';
