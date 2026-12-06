-- Invoice numbers at the opening of a case (06/12/2026): a number this creditor already has, in a case this person may
-- not see, is kept as the reference of the creditor and a number is drawn instead. This tells which of the numbers given
-- are taken for the creditor, without any case, amount or debtor.
GRANT SELECT (creditor_id) ON case_invoices TO legarec_definer;
GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

CREATE FUNCTION app.taken_invoice_numbers(target_creditor uuid, wanted text[]) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.staff_role() IS NULL OR app.staff_role() NOT IN ('DIRECTOR', 'COLLECTION_MANAGER', 'CLAIMS_OFFICER') OR cardinality(wanted) > 50 THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN ARRAY(
    SELECT DISTINCT lower(i.number) FROM public.case_invoices i
    WHERE i.creditor_id = target_creditor AND lower(i.number) = ANY (SELECT lower(w) FROM unnest(wanted) w)
  );
END
$$;
REVOKE ALL ON FUNCTION app.taken_invoice_numbers(uuid, text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.taken_invoice_numbers(uuid, text[]) TO legarec_staff;

RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
