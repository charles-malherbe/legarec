-- The official titles of the NAF 2025, in force on 1 January 2027, run up to 152 characters: 150 refused two of them (18/12/2026).
ALTER TABLE creditors DROP CONSTRAINT IF EXISTS creditors_sector_check;
ALTER TABLE creditors ADD CONSTRAINT creditors_sector_check CHECK (length(sector) <= 200);
