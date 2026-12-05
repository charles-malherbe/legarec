-- An invitation link handed over in person (Équipe › Invitations, « Lien à remettre », 05/12/2026): drawn by the API for
-- whoever administers the team, when no e-mail can reach the person. Its digest only is kept, as for the links of the
-- e-mails; the last one drawn is the only one that works; the Director is told when someone else draws it.
ALTER TYPE support_action ADD VALUE 'INVITATION_LINK';

GRANT INSERT (purpose, user_id, token_hash, expires_at) ON auth_tokens TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.hand_over_invitation(target uuid, digest bytea) RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  drawn uuid;
  -- As long as the link of the e-mail.
  until constant timestamptz := now() + interval '72 hours';
BEGIN
  -- The same people as for cancelling it: the Director, or on their behalf the holder of the administrative delegation.
  IF NOT app.administers_office() THEN
    PERFORM app.refuse('42501');
  END IF;
  PERFORM 1 FROM public.users WHERE id = target AND status = 'INVITED' AND id <> app.user_id()
    AND (role <> 'CREDITOR' OR (app.staff_role() = 'DEVELOPER') IS NOT TRUE) FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
  -- Two links at the same time: the second one closes the first (as the worker does).
  PERFORM pg_advisory_xact_lock(hashtextextended('link:' || target::text, 0));
  INSERT INTO public.auth_tokens (purpose, user_id, token_hash, expires_at) VALUES ('INVITATION', target, digest, until) RETURNING id INTO drawn;
  UPDATE public.auth_tokens SET used_at = now() WHERE user_id = target AND purpose = 'INVITATION' AND used_at IS NULL AND id <> drawn;
  IF app.staff_role() <> 'DIRECTOR' THEN
    PERFORM app.tell_director('SUPPORT_ACTION', app.user_id(), target, 'INVITATION_LINK');
  END IF;
  RETURN until;
END
$$;

REVOKE EXECUTE ON FUNCTION app.hand_over_invitation(uuid, bytea) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.hand_over_invitation(uuid, bytea) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
