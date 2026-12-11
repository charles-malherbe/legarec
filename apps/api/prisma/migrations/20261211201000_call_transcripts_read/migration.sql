-- Question 396 (answer of 11/12/2026): the transcription of a call is read by the Director and the Responsable du
-- recouvrement, on a case they read; never by a claims officer, the Developer or anyone else. The team never reads an
-- encrypted column: this function hands the cipher of one call to those two, and the API decrypts it and writes each
-- reading in the audit.
GRANT SELECT (call_id, case_id, id, text_cipher) ON call_transcripts TO legarec_definer;
CREATE POLICY definer_read ON call_transcripts FOR SELECT TO legarec_definer USING (true);
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.call_transcript(target uuid) RETURNS TABLE (id uuid, text_cipher bytea)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  -- Anyone else is shown nothing, as for a call out of reach.
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' OR app.staff_role() NOT IN ('DIRECTOR', 'COLLECTION_MANAGER') THEN
    RETURN;
  END IF;
  RETURN QUERY SELECT t.id, t.text_cipher FROM public.call_transcripts t JOIN public.cases c ON c.id = t.case_id
    WHERE t.call_id = target AND app.can_read_case(c.officer_id);
END
$$;
REVOKE ALL ON FUNCTION app.call_transcript(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.call_transcript(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
