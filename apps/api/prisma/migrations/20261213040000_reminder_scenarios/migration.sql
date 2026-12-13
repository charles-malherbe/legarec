-- Reminder scenarios of the firm (request of the user, 13/12/2026: « créer nos propres scénarios de relance »). The two of
-- the catalogue become rows whose name and clientele stay fixed and which are never hidden; the firm adds its own, changes
-- them, hides them, never removes them. Nothing leaves by itself (question 216): the steps are a plan, shown on each case and
-- followed by the team.
-- A mandate or a case that follows a scenario of the firm names it in `scenario_id`; without it, it follows the one of its
-- code. Its code keeps the clientele of the scenario, so that every rule that reads it stays the same.
CREATE TABLE reminder_scenarios (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  code scenario_code UNIQUE,
  audience scenario_code NOT NULL,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 60 AND name !~ '[[:cntrl:]]'),
  -- Days from the oldest due date not paid, a channel, a title and a switch: what the contracts check, checked again here.
  steps jsonb NOT NULL CHECK (
    jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) BETWEEN 1 AND 12
    AND NOT jsonb_path_exists(steps, '$[*] ? (!(@.day.type() == "number" && @.day >= -30 && @.day <= 365 && @.day == @.day.floor()
      && @.channel like_regex "^(EMAIL|SMS|CALL|LETTER|REGISTERED_LETTER)$" && @.title like_regex "^[^[:cntrl:]]{1,80}$"
      && @.active.type() == "boolean"))')),
  hidden boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_by uuid REFERENCES users (id),
  updated_by uuid REFERENCES users (id),
  on_behalf_of_id uuid REFERENCES users (id),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL DEFAULT now(),
  CHECK (code IS NULL OR (audience = code AND NOT hidden))
);
CREATE UNIQUE INDEX reminder_scenarios_name ON reminder_scenarios (lower(name));

-- The two of the catalogue, with the steps of Paramètres › Scénarios de relance as the firm left them: until now, one list of
-- steps served both. The switches and the choice of the page go with them.
ALTER TABLE settings NO FORCE ROW LEVEL SECURITY;
INSERT INTO reminder_scenarios (code, audience, name, steps)
SELECT v.code, v.code, v.name, (
  SELECT jsonb_agg(jsonb_build_object('day', s.day, 'channel', s.channel, 'title', s.title,
      'active', coalesce((SELECT t.value = 'true'::jsonb FROM settings t WHERE t.key = 'firm.scenarios.' || s.field AND jsonb_typeof(t.value) = 'boolean'), s.active))
    ORDER BY s.position)
  FROM (VALUES (1, 's1', -3, 'EMAIL', 'Rappel avant échéance', true), (2, 's2', 7, 'EMAIL', 'Relance n°1, rappel amiable', true),
    (3, 's3', 21, 'SMS', 'Relance SMS', true), (4, 's4', 30, 'EMAIL', 'Relance n°2, relance ferme', true),
    (5, 's5', 45, 'CALL', 'Appel du gestionnaire', true), (6, 's6', 60, 'REGISTERED_LETTER', 'Mise en demeure', false))
    AS s (position, field, day, channel, title, active))
FROM (VALUES ('BUSINESS'::scenario_code, 'Professionnels (B2B), standard'), ('CONSUMER'::scenario_code, 'Particuliers (B2C)')) AS v (code, name);
DELETE FROM settings WHERE key ~ '^firm\.scenarios\.(s[1-6]|scenario)$';
ALTER TABLE settings FORCE ROW LEVEL SECURITY;

-- The name and the code of the two of the catalogue never change (their clientele and visibility: the check above).
CREATE FUNCTION app.keep_catalogue_scenarios() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF (NEW.code, NEW.created_by, NEW.created_at) IS DISTINCT FROM (OLD.code, OLD.created_by, OLD.created_at)
    OR (OLD.code IS NOT NULL AND NEW.name IS DISTINCT FROM OLD.name) THEN
    RAISE EXCEPTION 'scenario of the catalogue' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER keep_catalogue BEFORE UPDATE ON reminder_scenarios FOR EACH ROW EXECUTE FUNCTION app.keep_catalogue_scenarios();

-- Read by the team; written by the Director, or the holder of the administrative delegation on their behalf (Paramètres du
-- cabinet), in their own name. None is ever removed.
CALL app.secure('reminder_scenarios');
CREATE POLICY staff_read ON reminder_scenarios FOR SELECT TO legarec_staff USING ((SELECT app.staff_role()) IS NOT NULL);
CREATE POLICY staff_add ON reminder_scenarios FOR INSERT TO legarec_staff WITH CHECK (
  (SELECT app.acts_as_director('ADMINISTRATIVE')) AND code IS NULL AND NOT hidden AND created_by = (SELECT app.user_id())
  AND updated_by = (SELECT app.user_id()) AND on_behalf_of_id IS NOT DISTINCT FROM (SELECT app.on_behalf_of()));
CREATE POLICY staff_change ON reminder_scenarios FOR UPDATE TO legarec_staff USING ((SELECT app.acts_as_director('ADMINISTRATIVE')))
  WITH CHECK ((SELECT app.acts_as_director('ADMINISTRATIVE')) AND updated_by = (SELECT app.user_id())
    AND on_behalf_of_id IS NOT DISTINCT FROM (SELECT app.on_behalf_of()));
GRANT SELECT (id, code, audience, name, steps, hidden, version, created_by, updated_by, on_behalf_of_id, created_at, updated_at) ON reminder_scenarios TO legarec_staff;
GRANT INSERT (audience, name, steps, created_by, updated_by, on_behalf_of_id) ON reminder_scenarios TO legarec_staff;
GRANT UPDATE (audience, name, steps, hidden, version, updated_by, on_behalf_of_id, updated_at) ON reminder_scenarios TO legarec_staff;

-- The scenario a mandate or a case follows, when the firm created it.
ALTER TABLE mandates ADD COLUMN scenario_id uuid REFERENCES reminder_scenarios (id);
ALTER TABLE cases ADD COLUMN scenario_id uuid REFERENCES reminder_scenarios (id);
CREATE INDEX mandates_scenario ON mandates (scenario_id) WHERE scenario_id IS NOT NULL;
CREATE INDEX cases_scenario ON cases (scenario_id) WHERE scenario_id IS NOT NULL;
GRANT SELECT (scenario_id) ON mandates TO legarec_staff, legarec_worker;
GRANT INSERT (scenario_id) ON mandates TO legarec_staff;
GRANT SELECT (scenario_id) ON cases TO legarec_staff, legarec_worker;
GRANT INSERT (scenario_id) ON cases TO legarec_staff;
