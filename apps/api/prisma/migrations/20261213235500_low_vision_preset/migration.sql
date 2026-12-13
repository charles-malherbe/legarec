-- « Mode malvoyant » as the user listed it on 13/12/2026: light theme, text at 110 %, enhanced contrast, standard
-- spacing, the very legible font, every marker, persistent messages, reduced animations (LOW_VISION_PRESET in
-- packages/contracts), instead of text at 150 %, airy spacing, the standard font and the animations of the device. A
-- profile still on the former preset, never adjusted since, takes the new one, as displayOf already reads it; a display
-- adjusted stays as it is, and so does the theme of each person.
UPDATE users
SET display = '{"lowVision": true, "textSize": 110, "contrast": "enhanced", "spacing": "standard", "font": "legible", "underlineLinks": true, "strongFocus": true, "iconLabels": true, "messages": "persistent", "motion": "reduced"}'::jsonb
WHERE display ->> 'lowVision' = 'true'
  AND coalesce(display ->> 'textSize', '100') = '150'
  AND coalesce(display ->> 'contrast', 'standard') = 'enhanced'
  AND coalesce(display ->> 'spacing', 'standard') = 'airy'
  AND coalesce(display ->> 'font', 'roboto') = 'roboto'
  AND coalesce(display ->> 'underlineLinks', 'false') = 'true'
  AND coalesce(display ->> 'strongFocus', 'false') = 'true'
  AND coalesce(display ->> 'iconLabels', 'false') = 'true'
  AND coalesce(display ->> 'messages', 'normal') = 'persistent'
  AND coalesce(display ->> 'motion', 'device') = 'device';
