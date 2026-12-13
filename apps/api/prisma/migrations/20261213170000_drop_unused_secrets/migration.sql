-- Two secrets nothing reads leave Secrets et clés (request of the user, 13/12/2026: « Supprimer Secrets et clés qui sont
-- inutiles »): TCX_MCP_SECRET, kept only since 11/12/2026, and RECORDINGS_SFTP_PASSWORD, the password of the account
-- `legarec-lecture` of an SFTP server outside this machine, deleted on 13/12/2026 (the API reads the archives of 3CX in
-- the folder given to its container). Their values go, revoked or not (the journal keeps its lines, which name them as
-- text). Their names stay in the type, as OVH_SMS_* (an enum value cannot be dropped without rebuilding the type and
-- everything that takes it), never again in the vault: the API refuses them (`serviceSecret`).

ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE name::text IN ('TCX_MCP_SECRET', 'RECORDINGS_SFTP_PASSWORD');
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;

-- Read by nothing now: the password of that server.
DROP FUNCTION app.recordings_sftp_password();
