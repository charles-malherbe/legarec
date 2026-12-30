-- Four more means of payment (asked by the user, 30/12/2026, DECISIONS.md). Added alone: PostgreSQL uses a new value from the
-- next migration on only.
ALTER TYPE payment_method ADD VALUE 'CARD';
ALTER TYPE payment_method ADD VALUE 'DIRECT_DEBIT';
ALTER TYPE payment_method ADD VALUE 'CASH';
ALTER TYPE payment_method ADD VALUE 'UNSPECIFIED';
