-- Statuses of the invoices and their Legarec reference (demandes de l'utilisateur du 17/12/2026, DECISIONS.md).
--
-- 1. The state of an invoice, until now only « paid or not » (UNPAID, PARTIAL, PAID written by the allocations; DISPUTED,
--    REMINDED and PLAN never written), becomes the status of its processing, in the words of the user: À traiter, En cours
--    de traitement, Facture réglée, Promesse de paiement, Échéancier, Demande de duplicata. The same column is kept rather
--    than a second one beside it. The team sets it from the invoice line of the case page; the database sets it itself
--    where it knows the fact: Facture réglée once the principal is paid by the allocations, Échéancier while a plan of the
--    case is active, Promesse de paiement when a call says the debtor promised.
-- 2. Every invoice receives a reference of its own, « LGR- » and eight characters drawn at random among letters and digits
--    that cannot be mistaken for one another (no 0, O, 1, I nor L), unique in the whole database, never changed. It can
--    never be read as a case reference (LGR-AAAA-NNNNN, question 56): the matching of the transfers is not misled.

-- ---------------------------------------------------------------- 1. Statuses

CREATE TYPE invoice_status AS ENUM ('TO_PROCESS', 'IN_PROGRESS', 'SETTLED', 'PROMISE', 'PLAN', 'DUPLICATE_REQUEST');

-- The policy that names the old values goes, and comes back below with the new ones.
DROP POLICY staff_typed ON case_invoices;
ALTER TABLE case_invoices ALTER COLUMN state DROP DEFAULT;
ALTER TABLE case_invoices ALTER COLUMN state TYPE invoice_status USING (
  CASE state::text
    WHEN 'UNPAID' THEN 'TO_PROCESS'
    WHEN 'PAID' THEN 'SETTLED'
    WHEN 'PLAN' THEN 'PLAN'
    ELSE 'IN_PROGRESS'
  END
)::invoice_status;
DROP TYPE invoice_state;
ALTER TYPE invoice_status RENAME TO invoice_state;
ALTER TABLE case_invoices ALTER COLUMN state SET DEFAULT 'TO_PROCESS';
-- A paid invoice is settled, whatever was written before.
UPDATE case_invoices SET state = 'SETTLED' WHERE principal_paid_cents = principal_cents AND state <> 'SETTLED';
-- The invoices left to pay of a case whose plan is active are under that plan.
UPDATE case_invoices i SET state = 'PLAN'
WHERE i.principal_paid_cents < i.principal_cents AND i.state IN ('TO_PROCESS', 'IN_PROGRESS')
  AND EXISTS (SELECT 1 FROM payment_plans p WHERE p.case_id = i.case_id AND p.status = 'ACTIVE');

-- In one's own name, and as they are when they are typed: neither paid nor verified, to process.
CREATE POLICY staff_typed ON case_invoices AS RESTRICTIVE FOR INSERT TO legarec_staff
  WITH CHECK (created_by = (SELECT app.user_id()) AND principal_paid_cents = 0 AND state = 'TO_PROCESS');

-- The team changes the status alone, on the cases it acts on (policy staff_update of app.secure_case_table).
GRANT UPDATE (state) ON case_invoices TO legarec_staff;

-- ---------------------------------------------------------------- 2. Reference

ALTER TABLE case_invoices ADD COLUMN reference text;

GRANT SELECT (reference) ON case_invoices TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- « LGR-7KQ2MZ9P »: eight characters among 31, drawn from a random UUID; drawn again in the rare case it is taken.
CREATE FUNCTION app.new_invoice_reference() RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  noise bytea;
  drawn text;
BEGIN
  LOOP
    noise := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    drawn := 'LGR-';
    FOR position IN 0..7 LOOP
      drawn := drawn || substr(alphabet, 1 + get_byte(noise, position) % 31, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.case_invoices i WHERE i.reference = drawn);
  END LOOP;
  RETURN drawn;
END
$$;
REVOKE ALL ON FUNCTION app.new_invoice_reference() FROM PUBLIC;

-- What is paid of each invoice follows its allocations: nobody writes it by hand. Paid in full, it is settled; a payment
-- that bounces after takes it back into processing; a first payment of an invoice still to process starts it.
CREATE OR REPLACE FUNCTION app.follow_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.component = 'PRINCIPAL' THEN
    UPDATE public.case_invoices i SET
      principal_paid_cents = i.principal_paid_cents + NEW.amount_cents,
      state = CASE
        WHEN i.principal_paid_cents + NEW.amount_cents = i.principal_cents THEN 'SETTLED'::invoice_state
        WHEN i.state = 'SETTLED' THEN 'IN_PROGRESS'::invoice_state
        WHEN i.state = 'TO_PROCESS' AND i.principal_paid_cents + NEW.amount_cents > 0 THEN 'IN_PROGRESS'::invoice_state
        ELSE i.state
      END
    WHERE i.id = NEW.invoice_id AND i.case_id = NEW.case_id;
  END IF;
  RETURN NULL;
END
$$;

-- A plan that becomes active covers the invoices left to pay of its case; one that ends without being paid (default,
-- cancelled, refused) gives them back to processing. A request of a copy waits for its copy.
CREATE FUNCTION app.follow_plan() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.status = 'ACTIVE' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'ACTIVE') THEN
    UPDATE public.case_invoices i SET state = 'PLAN'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state IN ('TO_PROCESS', 'IN_PROGRESS', 'PROMISE');
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'ACTIVE' AND NEW.status <> 'ACTIVE' THEN
    UPDATE public.case_invoices i SET state = 'IN_PROGRESS'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state = 'PLAN';
  END IF;
  RETURN NULL;
END
$$;

-- A call qualified « Promesse de paiement » covers the invoices left to pay of its case that are to process or in
-- processing; the qualification taken back, and no other promise of the case left, they go back to processing.
CREATE FUNCTION app.follow_promise() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.outcome = 'PROMISE_TO_PAY' AND (TG_OP = 'INSERT' OR OLD.outcome IS DISTINCT FROM 'PROMISE_TO_PAY') THEN
    UPDATE public.case_invoices i SET state = 'PROMISE'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state IN ('TO_PROCESS', 'IN_PROGRESS');
  ELSIF TG_OP = 'UPDATE' AND OLD.outcome = 'PROMISE_TO_PAY' AND NEW.outcome IS DISTINCT FROM 'PROMISE_TO_PAY'
    AND NOT EXISTS (SELECT 1 FROM public.calls k WHERE k.case_id = NEW.case_id AND k.id <> NEW.id AND k.outcome = 'PROMISE_TO_PAY') THEN
    UPDATE public.case_invoices i SET state = 'IN_PROGRESS'
    WHERE i.case_id = NEW.case_id AND i.principal_paid_cents < i.principal_cents AND i.state = 'PROMISE';
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION app.follow_plan(), app.follow_promise() FROM PUBLIC;
-- Whoever writes an invoice draws its reference: the team, the worker, and the functions of the deposits and imports
-- (legarec_definer, which owns it). The owner of the tables attaches the triggers and fills the invoices already there.
GRANT EXECUTE ON FUNCTION app.new_invoice_reference() TO legarec_owner, legarec_staff, legarec_worker;
GRANT EXECUTE ON FUNCTION app.follow_plan(), app.follow_promise() TO legarec_owner;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Every invoice already there receives one, then every new one, whoever writes it; it never changes.
UPDATE case_invoices SET reference = app.new_invoice_reference() WHERE reference IS NULL;
ALTER TABLE case_invoices
  ALTER COLUMN reference SET DEFAULT app.new_invoice_reference(),
  ALTER COLUMN reference SET NOT NULL,
  ADD CONSTRAINT case_invoices_reference CHECK (reference ~ '^LGR-[A-HJKMNP-Z2-9]{8}$');
CREATE UNIQUE INDEX case_invoices_reference_key ON case_invoices (reference);

CREATE FUNCTION app.keep_invoice_reference() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reference IS DISTINCT FROM OLD.reference THEN
    RAISE EXCEPTION 'the reference of an invoice never changes' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER keep_invoice_reference BEFORE UPDATE OF reference ON case_invoices FOR EACH ROW EXECUTE FUNCTION app.keep_invoice_reference();
CREATE TRIGGER follow_plan AFTER INSERT OR UPDATE OF status ON payment_plans FOR EACH ROW EXECUTE FUNCTION app.follow_plan();
CREATE TRIGGER follow_promise AFTER INSERT OR UPDATE OF outcome ON calls FOR EACH ROW EXECUTE FUNCTION app.follow_promise();

-- Read by everyone who reads the invoices.
GRANT SELECT (reference) ON case_invoices TO legarec_staff, legarec_worker, legarec_partner, legarec_debtor;
