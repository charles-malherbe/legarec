-- The mode of the telephony (asked by the user on 11/12/2026): Paramètres techniques › Téléphonie › « Mode de la
-- téléphonie », Simulé or Production, like the SMS. Until it says « Production », 3CX is never asked anything, even in
-- production with its keys typed.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- As before (migration 20261209100000_recordings_bucket), with the mode of the telephony.
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.telephonie.mode',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region', 'technical.stockage.recordings-bucket');
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
