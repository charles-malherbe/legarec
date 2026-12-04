-- The notice of a new message by SMS, for an individual (lot R, question 256): the e-mail of the kit asks for a SIREN, so an
-- individual is told by SMS that an answer of the team waits in their space. For the worker alone: the reference of the case
-- and the mobile it goes to, the most recent one a colleague confirmed on that case, never a number that answered STOP.
-- Nothing when there is none, the case is closed or forgotten, or the first letter has not left. The text is not kept.

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.portal_notice_sms(target uuid) RETURNS TABLE (phone text, reference text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
#variable_conflict use_column
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'SYSTEM' THEN
    PERFORM app.refuse('42501');
  END IF;
  RETURN QUERY SELECT k.value_normalized::text, c.reference::text
  FROM public.cases c
    JOIN public.debtors d ON d.id = c.debtor_id
    JOIN public.case_contacts k ON k.case_id = c.id
  WHERE c.id = target AND c.anonymized_at IS NULL AND d.anonymized_at IS NULL AND d.kind = 'INDIVIDUAL'
    AND c.first_letter_on IS NOT NULL AND c.closed_on IS NULL
    AND k.kind = 'PHONE' AND k.status = 'VERIFIED' AND k.invalidated_at IS NULL AND k.value_normalized ~ '^0[67][0-9]{8}$'
    AND NOT EXISTS (SELECT 1 FROM public.phone_opt_outs o WHERE o.phone = k.value_normalized AND o.lifted_at IS NULL)
  ORDER BY k.created_at DESC
  LIMIT 1;
END
$$;
REVOKE ALL ON FUNCTION app.portal_notice_sms(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.portal_notice_sms(uuid) TO legarec_worker;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
