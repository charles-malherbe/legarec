-- The e-mails received, sorted by the assistant (docs/ia.md, « E-mails »; proposal 20 of 07/12/2026): a category, a summary,
-- a few facts and the actions to open, proposed from the last message of a conversation and what its case says of the debt;
-- and, when a colleague asks for it, a draft of the answer. Only a message with a case is ever sent (question 370): without
-- one, nothing says whom it concerns, nor which facts may go with it. Kept as the summaries are, with the message they answer.

ALTER TYPE ai_feature ADD VALUE 'EMAIL_TRIAGE';
ALTER TYPE ai_feature ADD VALUE 'EMAIL_DRAFT';

-- The message received: no key towards it, as none goes from a case table elsewhere than to its case; both go with the case
-- (`app.forget_case`), and a message is never deleted without it.
ALTER TABLE ai_suggestions
  ADD COLUMN exchange_id uuid,
  ADD CONSTRAINT ai_suggestions_exchange CHECK ((exchange_id IS NOT NULL) = (feature::text IN ('EMAIL_TRIAGE', 'EMAIL_DRAFT')));
CREATE INDEX ai_suggestions_exchange ON ai_suggestions (exchange_id, created_at DESC) WHERE exchange_id IS NOT NULL;

GRANT SELECT (exchange_id) ON ai_suggestions TO legarec_staff;
GRANT SELECT (exchange_id), INSERT (exchange_id) ON ai_suggestions TO legarec_worker;
