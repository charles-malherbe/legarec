-- The names the follow-up of the payment plans needs (17/12/2026), each a value of its type once this migration is over:
-- the next one uses them. EXPIRED: a plan proposed to its debtor and not signed within the days of Paramètres › Règles et
-- validations (15 by default). PLAN_EXPIRED: the notice told to the colleague of the case.
ALTER TYPE plan_status ADD VALUE 'EXPIRED';
ALTER TYPE notification_kind ADD VALUE 'PLAN_EXPIRED';
