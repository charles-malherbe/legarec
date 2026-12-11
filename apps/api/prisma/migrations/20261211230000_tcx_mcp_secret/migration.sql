-- The secret of the MCP server of 3CX (asked by the user on 11/12/2026: « Secret MCP 3CX »): typed in Paramètres
-- techniques › Secrets et clés, kept encrypted in the vault like the other keys of the services, never shown again. Nothing
-- reads it yet.
ALTER TYPE secret_name ADD VALUE 'TCX_MCP_SECRET' AFTER 'TCX_API_CLIENT_SECRET';
