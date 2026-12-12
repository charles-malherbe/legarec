-- The names the signature of a plan needs (12/12/2026), each a value of its type once this migration is over: the next one
-- uses them. PLAN_SEAL_KEY: an internal key, drawn by the API, that seals each signature and digests its one-time codes.
-- PLAN_SIGNED: the notice told to the colleague of the case once its debtor has signed.
ALTER TYPE secret_name ADD VALUE 'PLAN_SEAL_KEY' AFTER 'LOOKUP_KEY';
ALTER TYPE notification_kind ADD VALUE 'PLAN_SIGNED';
