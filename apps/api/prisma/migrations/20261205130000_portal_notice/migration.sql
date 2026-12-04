-- The notice of a new message (lot R, question 241, after the answers of the team in the space of the debtor): the
-- validated e-mail « Nouveau message » of the kit, to the main address of the case, whose button opens the messages of the
-- space; nothing of the answer itself. One line of `sendings` like the other automatic e-mails (Resend, its webhooks, the
-- sweep), template PORTAL_NOTICE. Exempted from the cap of contacts (rules of the API: « avis de nouveau message »): it is
-- not counted in it.

ALTER TABLE sendings DROP CONSTRAINT sendings_template_check;
ALTER TABLE sendings ADD CONSTRAINT sendings_template_check
  CHECK (template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'CLEARANCE', 'INSTALLMENT', 'DOCUMENT', 'PORTAL_NOTICE'));

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- As before (20261204210000_staff_contact_caps), without the notices of a new message.
CREATE OR REPLACE FUNCTION app.debtor_contacts(person uuid, wanted text, from_day date, to_day date, leaving uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT (SELECT count(*)::integer FROM public.sendings s JOIN public.cases c ON c.id = s.case_id
      WHERE c.debtor_id = person AND (s.status <> 'FAILED' OR s.confirmed_at IS NOT NULL) AND s.template <> 'PORTAL_NOTICE'
        AND ((wanted = 'EMAIL' AND s.channel = 'EMAIL') OR (wanted = 'LETTER' AND s.channel IN ('LETTER', 'REGISTERED_LETTER')))
        AND (coalesce(s.sent_at, s.confirmed_at, s.created_at) AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day)
    + (SELECT count(*)::integer FROM public.exchanges e JOIN public.cases c ON c.id = e.case_id
      WHERE c.debtor_id = person AND e.direction = 'OUT' AND e.channel::text = wanted AND e.state::text <> 'FAILED'
        AND e.id IS DISTINCT FROM leaving
        AND (e.occurred_at AT TIME ZONE 'Europe/Paris')::date BETWEEN from_day AND to_day
        AND NOT EXISTS (SELECT 1 FROM public.exchanges r WHERE r.conversation_id = e.conversation_id AND r.direction = 'IN'
          AND r.occurred_at BETWEEN e.occurred_at - interval '7 days' AND e.occurred_at))
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
