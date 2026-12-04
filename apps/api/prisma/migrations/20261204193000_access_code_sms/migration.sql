-- The access code asked again by text message (`access-code-sms`, queued by app.ask_code_by_sms since lot K). For the
-- worker alone: the code of the debtor, still sealed, and the mobile it goes to: the most recent one a colleague confirmed
-- among the announced and open cases of the debtor (question 89), never a number that answered STOP. Nothing when there is
-- none: the debtor was given the same answer either way.

GRANT SELECT (case_id, kind, status, value_normalized, invalidated_at, created_at) ON case_contacts TO legarec_definer;
GRANT SELECT (id, debtor_id, first_letter_on, closed_on, anonymized_at) ON cases TO legarec_definer;
GRANT SELECT (id, anonymized_at) ON debtors TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.access_code_sms(target uuid) RETURNS TABLE (debtor_id uuid, code_cipher bytea, phone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT a.debtor_id, a.code_cipher, k.value_normalized::text
  FROM public.debtor_access_codes a
    JOIN public.debtors d ON d.id = a.debtor_id
    JOIN public.cases c ON c.debtor_id = a.debtor_id
    JOIN public.case_contacts k ON k.case_id = c.id
  WHERE a.debtor_id = target AND d.anonymized_at IS NULL AND c.anonymized_at IS NULL
    AND c.first_letter_on IS NOT NULL AND c.closed_on IS NULL
    AND k.kind = 'PHONE' AND k.status = 'VERIFIED' AND k.invalidated_at IS NULL AND k.value_normalized ~ '^0[67][0-9]{8}$'
    AND NOT EXISTS (SELECT 1 FROM public.phone_opt_outs o WHERE o.phone = k.value_normalized AND o.lifted_at IS NULL)
  ORDER BY k.created_at DESC
  LIMIT 1;
END
$$;
REVOKE ALL ON FUNCTION app.access_code_sms(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.access_code_sms(uuid) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
