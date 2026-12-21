-- Four more statuses of an invoice (proposal accepted by the user, 21/12/2026, DECISIONS.md): partly paid, disputed,
-- cancelled by a credit note, written off. Added alone: PostgreSQL uses a new value from the next migration on only.
ALTER TYPE invoice_state ADD VALUE 'PARTIAL' AFTER 'IN_PROGRESS';
ALTER TYPE invoice_state ADD VALUE 'DISPUTED';
ALTER TYPE invoice_state ADD VALUE 'CREDITED';
ALTER TYPE invoice_state ADD VALUE 'WRITTEN_OFF';
