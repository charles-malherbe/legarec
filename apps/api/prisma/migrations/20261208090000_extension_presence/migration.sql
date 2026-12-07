-- The presence of the colleagues on the page Appels (proposal 18 of 07/12/2026, question 243): the state of each
-- extension at the last reading of 3CX by the worker. One line per extension, all replaced at each reading; nothing of a
-- call (neither number nor party). The team reads it through app.colleague_presence() only, and only while it is fresh:
-- when 3CX stops answering, every colleague goes back to « Statut inconnu ».

CREATE TABLE extension_presence (
  extension text PRIMARY KEY CHECK (extension ~ '^[0-9]{2,6}$'),
  state text NOT NULL CHECK (state IN ('AVAILABLE', 'ON_CALL', 'PAUSE', 'ABSENT')),
  read_at timestamptz(3) NOT NULL DEFAULT now()
);
CALL app.secure('extension_presence');

GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (extension, state, read_at), INSERT (extension, state), DELETE ON extension_presence TO legarec_definer;
CREATE POLICY definer_all ON extension_presence TO legarec_definer USING (true) WITH CHECK (true);
SET LOCAL ROLE legarec_definer;
-- For the worker alone, which reads 3CX: the states read, as `[{ "extension": "201", "state": "ON_CALL" }]`. A line that is
-- not one is left; the number of lines kept.
CREATE FUNCTION app.record_presence(states jsonb) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  kept integer;
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  IF jsonb_typeof(states) IS DISTINCT FROM 'array' OR jsonb_array_length(states) > 500 THEN
    RETURN 0;
  END IF;
  DELETE FROM public.extension_presence WHERE true;
  INSERT INTO public.extension_presence (extension, state)
    SELECT DISTINCT ON (e.value ->> 'extension') e.value ->> 'extension', e.value ->> 'state'
    FROM jsonb_array_elements(states) AS e(value)
    WHERE jsonb_typeof(e.value) = 'object' AND (e.value ->> 'extension') ~ '^[0-9]{2,6}$'
      AND (e.value ->> 'state') IN ('AVAILABLE', 'ON_CALL', 'PAUSE', 'ABSENT');
  GET DIAGNOSTICS kept = ROW_COUNT;
  RETURN kept;
END
$$;
-- For the team: the states read in the last minute (the worker reads 3CX every 15 seconds).
CREATE FUNCTION app.colleague_presence() RETURNS TABLE (extension text, state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'STAFF' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT p.extension, p.state FROM public.extension_presence p WHERE p.read_at > now() - interval '1 minute';
END
$$;
REVOKE ALL ON FUNCTION app.record_presence(jsonb), app.colleague_presence() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.record_presence(jsonb) TO legarec_worker;
GRANT EXECUTE ON FUNCTION app.colleague_presence() TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
