-- Claude no longer reads Legarec by MCP (request of the user, 23/12/2026: « Retirer claude mcp du site »): the card of Mon
-- compte, the switch of Intégrations et API, the `/assistant` routes and the extension are gone.
--
-- Erased here: every personal token, live or revoked, with the functions that drew, revoked and resumed them, and the
-- setting that opened the access. The journal keeps its lines (tokens made, cases and creditors read by Claude).

ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
DELETE FROM settings WHERE key = 'technical.integrations.claude';
ALTER TABLE settings FORCE ROW LEVEL SECURITY;

DROP FUNCTION app.create_personal_token(uuid, text, bytea);
DROP FUNCTION app.revoke_personal_token(uuid);
DROP FUNCTION app.resume_personal_token(text[]);
DROP TABLE personal_tokens;
