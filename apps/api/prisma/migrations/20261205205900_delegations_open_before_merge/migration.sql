-- Migration 20261205210000_two_delegations turns the open OFFICE delegation into an ADMINISTRATIVE one before it drops
-- the index delegations_open, still unique on the kind alone: where the manager holds the administrative delegation and
-- the Developer the OFFICE one, as in production, the two collide and the migration stops (deployment of 05/12/2026).
-- A merged migration is not changed: this one, just before, makes the index not unique under the same name, and the
-- next one drops it and makes it unique on the kind and the role. Only where OFFICE still exists, that is where the
-- next migration has not run: elsewhere the right index stays as it is.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = 'delegation_kind' AND e.enumlabel = 'OFFICE') THEN
    DROP INDEX delegations_open;
    CREATE INDEX delegations_open ON delegations (kind) WHERE withdrawn_at IS NULL;
  END IF;
END
$$;
