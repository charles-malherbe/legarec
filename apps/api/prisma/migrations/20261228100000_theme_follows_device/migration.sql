-- The theme follows the device everywhere (request of the user, 28/12/2026: « Automatique partout »). Every account was
-- created with « Clair », so that value says nothing of a choice: it becomes « Système », which shows the light theme on a
-- device in light mode, as before. « Sombre » could only be chosen: it is kept. Anyone can still choose « Clair » again.
ALTER TABLE users ALTER COLUMN theme SET DEFAULT 'system';

ALTER TABLE users NO FORCE ROW LEVEL SECURITY;
UPDATE users SET theme = 'system' WHERE theme = 'light';
ALTER TABLE users FORCE ROW LEVEL SECURITY;
