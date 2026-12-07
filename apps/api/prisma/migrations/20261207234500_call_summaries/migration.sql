-- The calls summarized by the assistant (docs/ia.md, « Appels »; proposal 19 of 07/12/2026): after a call whose
-- recording was announced, the worker reads the recording at 3CX, has it transcribed and asks for the sheet of the call;
-- the colleague who called applies it or ignores it. Neither the recording nor the transcription is kept (question 361):
-- only the proposal, with a few lines quoted from the transcription, which go after 6 months as the transcriptions do
-- (decision of 25/11/2026, question 77).

ALTER TYPE ai_feature ADD VALUE 'CALL_SUMMARY';

-- The call summarized: no key towards it, as none goes from a case table elsewhere than to its case; both go with the case
-- (`app.forget_case`).
ALTER TABLE ai_suggestions
  ADD COLUMN call_id uuid,
  ADD CONSTRAINT ai_suggestions_call CHECK ((call_id IS NOT NULL) = (feature::text = 'CALL_SUMMARY'));
CREATE INDEX ai_suggestions_call ON ai_suggestions (call_id, created_at DESC) WHERE call_id IS NOT NULL;

GRANT SELECT (call_id) ON ai_suggestions TO legarec_staff;
GRANT SELECT (call_id), INSERT (call_id) ON ai_suggestions TO legarec_worker;

-- Every night, by the retention: the lines quoted from a call lose their place in the journal after 6 months; the rest of
-- the line (what was proposed, its cost, the decision) stays its year, as every suggestion.
GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (feature, output), UPDATE (output) ON ai_suggestions TO legarec_definer;
CREATE POLICY definer_forget_lines ON ai_suggestions FOR UPDATE TO legarec_definer
  USING (feature::text = 'CALL_SUMMARY' AND created_at < now() - interval '6 months')
  WITH CHECK (feature::text = 'CALL_SUMMARY');
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.forget_call_lines() RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  removed integer;
BEGIN
  UPDATE public.ai_suggestions SET output = output - 'lines'
  WHERE feature::text = 'CALL_SUMMARY' AND created_at < now() - interval '6 months' AND output ? 'lines';
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END
$$;
REVOKE ALL ON FUNCTION app.forget_call_lines() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.forget_call_lines() TO legarec_retention;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
