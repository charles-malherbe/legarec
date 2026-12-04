-- A coordinate marked as wrong, then put right by a colleague, is said « rétablie »: it was not merely changed.
ALTER TABLE case_contact_events DROP CONSTRAINT case_contact_events_what_check;
ALTER TABLE case_contact_events ADD CONSTRAINT case_contact_events_what_check
  CHECK (what IN ('ADDED', 'REPLACED', 'VERIFIED', 'INVALIDATED', 'MADE_PRIMARY', 'CHANGED', 'RESTORED'));
