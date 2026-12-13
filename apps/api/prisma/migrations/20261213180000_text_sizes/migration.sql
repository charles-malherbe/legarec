-- Text sizes from 100 to 150 %, by 10 (request of the user, 13/12/2026), instead of 100, 125, 150, 175 and 200 %. A size
-- kept before becomes the nearest one offered, as displayOf reads it (textSizeOf in packages/contracts): 125 → 130,
-- 175 and 200 → 150. The other settings of the display are left as they are.
ALTER TABLE users DROP CONSTRAINT users_display;

UPDATE users
SET display = jsonb_set(display, '{textSize}', CASE display ->> 'textSize' WHEN '125' THEN '130'::jsonb ELSE '150'::jsonb END)
WHERE display ->> 'textSize' IN ('125', '175', '200');

ALTER TABLE users ADD CONSTRAINT users_display CHECK (
  jsonb_typeof(display) = 'object'
  AND display - ARRAY['lowVision', 'textSize', 'contrast', 'spacing', 'font', 'underlineLinks', 'strongFocus', 'iconLabels', 'messages', 'motion'] = '{}'
  AND coalesce(display -> 'textSize', '100') IN ('100', '110', '120', '130', '140', '150')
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
