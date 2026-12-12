-- The recordings of the calls on the SFTP server of the firm (asked by the user on 12/12/2026: « supprimer bucket
-- legarec-appels, on sauvegarde enregistrement et transcription via 3CX sur serveur FTP », listening kept in Legarec).
-- 3CX archives the recordings and their transcriptions there with its own account; Legarec copies nothing any more. Once a
-- sheet says the recording was announced, the worker notes where 3CX keeps it; « Écouter » reads it on the server with
-- the account `legarec-lecture`, read only. The bucket of the recordings and its two keys go.

-- ---------------------------------------------------------------- The password of `legarec-lecture`
-- A value of the type once this migration is over: below, only the text of its name is compared. The two names of the
-- bucket stay in the type, unused; their rows go (the journal keeps its lines, which name the key as text).
ALTER TYPE secret_name ADD VALUE 'RECORDINGS_SFTP_PASSWORD' AFTER 'TCX_MCP_SECRET';
ALTER TABLE vault_secrets NO FORCE ROW LEVEL SECURITY;
DELETE FROM vault_secrets WHERE name::text IN ('S3_RECORDINGS_ACCESS_KEY', 'S3_RECORDINGS_SECRET_KEY');
ALTER TABLE vault_secrets FORCE ROW LEVEL SECURITY;
ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
DELETE FROM settings WHERE key = 'technical.stockage.recordings-bucket';
ALTER TABLE settings FORCE ROW LEVEL SECURITY;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
DROP FUNCTION app.recording_keys();
-- The team only, to listen: the worker never opens the server. Someone no longer recognised is refused.
CREATE FUNCTION app.recordings_sftp_password(OUT id uuid, OUT value_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT s.id, s.value_cipher INTO id, value_cipher FROM public.vault_secrets s
    WHERE s.name::text = 'RECORDINGS_SFTP_PASSWORD' AND s.kind = 'SERVICE' AND s.status = 'VALID' AND s.value_cipher IS NOT NULL;
END
$$;
REVOKE ALL ON FUNCTION app.recordings_sftp_password() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.recordings_sftp_password() TO legarec_staff;

-- As before (migration 20261211100000_telephony_mode), with the SFTP server instead of the bucket of the recordings.
CREATE OR REPLACE FUNCTION app.service_settings() RETURNS TABLE (key text, value jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() NOT IN ('STAFF', 'CREDITOR', 'DEBTOR', 'SYSTEM') THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT s.key, s.value FROM public.settings s WHERE s.key IN (
    'technical.emails.mode', 'technical.emails.ovh-mode', 'technical.courriers.mode', 'technical.smspartner.mode',
    'technical.telephonie.mode', 'technical.telephonie.archive-host', 'technical.telephonie.archive-port',
    'technical.telephonie.archive-user', 'technical.telephonie.archive-folder', 'technical.telephonie.archive-fingerprint',
    'technical.secrets.url', 'technical.assistant.enabled', 'technical.assistant.provider', 'technical.assistant.base-url',
    'technical.assistant.fast', 'technical.assistant.advanced', 'technical.assistant.price-input',
    'technical.assistant.price-output', 'technical.assistant.transcription-model', 'technical.assistant.price-transcription',
    'technical.stockage.bucket', 'technical.stockage.region');
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- ---------------------------------------------------------------- Where each recording is
-- Either a file copied before (on the disk of the server, encrypted, until it is purged), or its place on the SFTP server,
-- relative to the folder of the archives: never both. Nothing of the debtor in it but what 3CX puts in its file names.
ALTER TABLE call_recordings
  ADD COLUMN archive_path text UNIQUE CHECK (
    char_length(archive_path) BETWEEN 1 AND 500 AND archive_path ~ '^[A-Za-z0-9_.()+ -]+(/[A-Za-z0-9_.()+ -]+)*$'
    AND archive_path !~ '(^|/)\.\.?(/|$)'),
  ALTER COLUMN storage_key DROP NOT NULL,
  ALTER COLUMN size_bytes DROP NOT NULL,
  ADD CONSTRAINT call_recordings_one_place CHECK ((storage_key IS NULL) <> (archive_path IS NULL)),
  ADD CONSTRAINT call_recordings_copied_size CHECK (storage_key IS NULL OR size_bytes IS NOT NULL);
GRANT SELECT (archive_path) ON call_recordings TO legarec_staff;
GRANT INSERT (archive_path) ON call_recordings TO legarec_worker;
