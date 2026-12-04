-- Display settings of each person (docs/propositions/malvoyants.md, DECISIONS.md, 28/11/2026): size of the text,
-- contrast, spacing, font, markers, messages and animations, instead of the single « Mode malvoyant » switch. They may
-- tell that someone sees badly: the team reads the accounts of the others (policy staff_read), so it is given no right
-- on this column, and two functions read and write one's own, in the espace as in the creditors' portal. A setting
-- left out is the standard one: the API completes them (displayOf in packages/contracts).
ALTER TABLE users
  ADD COLUMN display jsonb NOT NULL DEFAULT '{}',
  ADD CONSTRAINT users_display CHECK (
    jsonb_typeof(display) = 'object'
    AND display - ARRAY['lowVision', 'textSize', 'contrast', 'spacing', 'font', 'underlineLinks', 'strongFocus', 'iconLabels', 'messages', 'motion'] = '{}'
    AND coalesce(display -> 'textSize', '100') IN ('100', '125', '150', '175', '200')
    AND coalesce(display -> 'contrast', '"standard"') IN ('"standard"', '"enhanced"', '"high"')
    AND coalesce(display -> 'spacing', '"standard"') IN ('"standard"', '"airy"')
    AND coalesce(display -> 'font', '"roboto"') IN ('"roboto"', '"legible"')
    AND coalesce(display -> 'messages', '"normal"') IN ('"normal"', '"persistent"')
    AND coalesce(display -> 'motion', '"device"') IN ('"device"', '"reduced"')
    AND coalesce(jsonb_typeof(display -> 'lowVision'), 'boolean') = 'boolean'
    AND coalesce(jsonb_typeof(display -> 'underlineLinks'), 'boolean') = 'boolean'
    AND coalesce(jsonb_typeof(display -> 'strongFocus'), 'boolean') = 'boolean'
    AND coalesce(jsonb_typeof(display -> 'iconLabels'), 'boolean') = 'boolean'
  );
-- The former switch becomes the preset, as one click on « Mode malvoyant » now applies it.
UPDATE users SET display = '{"lowVision": true, "textSize": 150, "contrast": "enhanced", "spacing": "airy", "font": "roboto", "underlineLinks": true, "strongFocus": true, "iconLabels": true, "messages": "persistent", "motion": "device"}'
WHERE low_vision;
ALTER TABLE users DROP COLUMN low_vision;

GRANT SELECT (display, theme), UPDATE (display, theme) ON users TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- One's own, as a member of the team or the user of a creditor: nothing about anyone else.
-- The theme with them: the creditors' portal has no other right on its account.
CREATE FUNCTION app.my_display() RETURNS TABLE (display jsonb, theme user_theme)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT u.display, u.theme FROM public.users u
  WHERE u.id = app.user_id() AND (app.staff_role() IS NOT NULL OR app.partner_creditor() IS NOT NULL);
$$;
CREATE FUNCTION app.save_display(chosen jsonb, chosen_theme user_theme) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  UPDATE public.users u SET display = chosen, theme = chosen_theme
  WHERE u.id = app.user_id() AND (app.staff_role() IS NOT NULL OR app.partner_creditor() IS NOT NULL);
$$;
-- An account disabled for two years is nobody any more: how it saw the screen goes with its name.
CREATE OR REPLACE FUNCTION app.anonymize_accounts() RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  old uuid[];
  forgotten uuid[];
BEGIN
  -- Held until the end, so that none of them is opened again meanwhile; one that someone holds waits for the next purge.
  SELECT coalesce(array_agg(held.id), '{}') INTO forgotten FROM (
    SELECT u.id FROM public.users u WHERE u.status = 'INVITED' AND u.password_hash IS NULL AND u.invited_at < now() - interval '1 year' ORDER BY u.id FOR UPDATE SKIP LOCKED) held;
  DELETE FROM public.auth_tokens WHERE user_id = ANY (forgotten);
  DELETE FROM public.mailbox_requests WHERE user_id = ANY (forgotten);
  DELETE FROM public.users WHERE id = ANY (forgotten);
  SELECT coalesce(array_agg(held.id), '{}') INTO old FROM (
    SELECT u.id FROM public.users u WHERE u.status = 'DISABLED' AND u.anonymized_at IS NULL AND u.disabled_at < now() - interval '2 years' ORDER BY u.id FOR UPDATE SKIP LOCKED) held;
  DELETE FROM public.second_factors WHERE user_id = ANY (old);
  DELETE FROM public.backup_codes WHERE user_id = ANY (old);
  DELETE FROM public.auth_tokens WHERE user_id = ANY (old);
  DELETE FROM public.user_sessions WHERE user_id = ANY (old);
  DELETE FROM public.user_devices WHERE user_id = ANY (old);
  DELETE FROM public.notification_preferences WHERE user_id = ANY (old);
  DELETE FROM public.notifications WHERE user_id = ANY (old);
  DELETE FROM public.mailbox_requests WHERE user_id = ANY (old);
  UPDATE public.users SET first_name = 'Compte', last_name = 'anonymisé', email = id || '@anonyme.invalid', extension = NULL, password_hash = NULL, disabled_reason = NULL, substitute_id = NULL, display = '{}', anonymized_at = now()
  WHERE id = ANY (old);
  RETURN cardinality(old) + cardinality(forgotten);
END
$$;
REVOKE ALL ON FUNCTION app.my_display(), app.save_display(jsonb, user_theme) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.my_display(), app.save_display(jsonb, user_theme) TO legarec_staff, legarec_partner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
