-- The sector is now the official title of the main activity (NAF rév. 2), up to 129 characters (05/12/2026).
ALTER TABLE creditors DROP CONSTRAINT IF EXISTS creditors_sector_check;
ALTER TABLE creditors ADD CONSTRAINT creditors_sector_check CHECK (length(sector) <= 150);
