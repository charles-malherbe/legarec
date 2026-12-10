-- The draft of an answer to an SMS received (question 376, answered on 07/12/2026; docs/ia.md, « SMS »): asked by a
-- colleague who acts on the case, kept in the journal as the drafts of the e-mails are, with the SMS it answers.

ALTER TYPE ai_feature ADD VALUE 'SMS_DRAFT';

-- The SMS received, as the e-mail of a sorting or a draft: compared as text, the new value not being usable before commit.
ALTER TABLE ai_suggestions
  DROP CONSTRAINT ai_suggestions_exchange,
  ADD CONSTRAINT ai_suggestions_exchange CHECK ((exchange_id IS NOT NULL) = (feature::text IN ('EMAIL_TRIAGE', 'EMAIL_DRAFT', 'SMS_DRAFT')));
