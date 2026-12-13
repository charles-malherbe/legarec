-- Why a link of an account no longer works (13/12/2026, request of the user: « Cette invitation a expiré (validité 72
-- heures) » was shown for any link refused, one replaced by a later link or one already used included). Told only for a link
-- that matches a row, opened on the portal of its account: a later link of the same account and purpose (the last one drawn is
-- the only one that works; ids are UUID v7, in the order the links were drawn), the link already used, an invitation whose
-- password is chosen but whose second factor was not set within the quarter of an hour, or a link past its time. Nothing for an
-- account disabled, a portal closed, the other portal, or a link that matches no row (never drawn, cancelled with its
-- invitation, purged 48 hours after its end): the page then says only that the link no longer works.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.dead_link(wanted token_purpose, portal account_portal, hashes text[]) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT CASE
    WHEN u.status = 'DISABLED' OR (portal = 'STAFF') <> (u.role <> 'CREDITOR') OR (u.role = 'CREDITOR' AND c.portal_enabled IS NOT TRUE) THEN NULL
    WHEN EXISTS (SELECT 1 FROM public.auth_tokens n WHERE n.user_id = t.user_id AND n.purpose = t.purpose AND n.id > t.id) THEN 'REPLACED'
    WHEN t.used_at IS NOT NULL THEN 'USED'
    WHEN t.expires_at > now() THEN NULL
    WHEN t.opened_at IS NOT NULL THEN 'SETUP_EXPIRED'
    ELSE 'EXPIRED'
  END
  FROM public.auth_tokens t JOIN public.users u ON u.id = t.user_id LEFT JOIN public.creditors c ON c.id = u.creditor_id
  WHERE t.purpose = wanted AND t.token_hash = ANY (app.digests(hashes))
$$;

REVOKE EXECUTE ON FUNCTION app.dead_link(token_purpose, account_portal, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.dead_link(token_purpose, account_portal, text[]) TO legarec_auth;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
