-- The files the worker copies into the bucket, and brings back from it to the disk of the server (13/12/2026): the
-- documents and the signed agreements of the creditors. Never the images of the signatures, kept on the server like the
-- logo (12/12/2026), nor the recordings of the calls, which have a bucket of their own (question 383). Like
-- `app.referenced_files`, it reads no table for the worker: only this answer, for keys it already has.
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.copied_files(keys text[]) RETURNS SETOF text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- The purge alone, as for the sweep; and never a question larger than a batch.
  IF current_setting('role') <> 'legarec_retention' OR keys IS NULL OR cardinality(keys) > 1000 THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT d.storage_key FROM public.documents d WHERE d.storage_key = ANY (keys);
  RETURN QUERY SELECT a.storage_key FROM public.creditor_agreements a WHERE a.storage_key = ANY (keys);
END
$$;
REVOKE ALL ON FUNCTION app.copied_files(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.copied_files(text[]) TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
