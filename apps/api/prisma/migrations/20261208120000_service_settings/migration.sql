-- The settings of the services leave the files of the server for Paramètres techniques (07/12/2026): the modes of Resend,
-- OVH, MySendingBox and SMS Partner, the address of the API, the provider of the AI with its models and prices, and the
-- bucket of the documents. None is a secret (the keys stay in the vault), but the technical settings are read by the
-- Director and the Developer only: whoever's request needs one of these reads it here, and nothing else of the table.
-- A key that is not there is the safe value, chosen by the API (packages/contracts/src/serviceSettings.ts).

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- Someone who is no longer recognised is refused, not answered « nothing set »: the safe values would hide a fault.
CREATE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;
GRANT EXECUTE ON FUNCTION app.service_settings() TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
