-- The address of the 3CX instance moves from Paramètres techniques › Téléphonie to Secrets et clés, next to the two keys
-- of 3CX (05/12/2026). The value already typed follows it; its former versions stay under their old key (append only).

ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
UPDATE settings SET key = 'technical.secrets.instance' WHERE key = 'technical.telephonie.instance';
ALTER TABLE settings FORCE ROW LEVEL SECURITY;
