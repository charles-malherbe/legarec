-- The original of a letter that carried the access code (question 118): kept encrypted, read by the Director alone;
-- everywhere else, the copy without the code (the document it belongs to). The PDF is encrypted by the API with the key
-- of the access codes, bound to its line; the team never reads the cipher, the Director opens it through a function.

CREATE TABLE sealed_letters (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  -- The copy without the code, kept in the documents of the case: one original each.
  document_id uuid NOT NULL UNIQUE,
  pdf_cipher bytea NOT NULL CHECK (octet_length(pdf_cipher) BETWEEN 1 AND 20000000),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id),
  FOREIGN KEY (document_id, case_id) REFERENCES documents (id, case_id)
);
CREATE INDEX sealed_letters_case ON sealed_letters (case_id);

-- Written by the worker as the letter is kept; that a document has one is seen by the Director alone.
CALL app.secure_case_table('sealed_letters');
DROP POLICY staff_read ON sealed_letters;
DROP POLICY staff_insert ON sealed_letters;
DROP POLICY staff_update ON sealed_letters;
DROP POLICY staff_delete ON sealed_letters;
CREATE POLICY director_read ON sealed_letters FOR SELECT TO legarec_staff
  USING ((SELECT app.staff_role()) = 'DIRECTOR' AND case_id IN (SELECT c.id FROM public.cases c));
CREATE POLICY case_not_forgotten_add ON sealed_letters AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON sealed_letters AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_worker
  USING (app.case_writable(case_id));
GRANT SELECT (id, case_id, creditor_id, document_id, created_at) ON sealed_letters TO legarec_staff;
GRANT INSERT (id, case_id, creditor_id, document_id, pdf_cipher) ON sealed_letters TO legarec_worker;

-- The cipher, for the Director alone: the API opens it and notes the reading in the audit.
GRANT CREATE ON SCHEMA app TO legarec_definer;
GRANT SELECT (id, document_id, pdf_cipher) ON sealed_letters TO legarec_definer;
CREATE POLICY definer_read ON sealed_letters FOR SELECT TO legarec_definer USING (true);
SET LOCAL ROLE legarec_definer;
CREATE FUNCTION app.sealed_letter(target uuid) RETURNS TABLE (id uuid, pdf_cipher bytea)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT s.id, s.pdf_cipher FROM public.sealed_letters s WHERE s.document_id = target AND app.staff_role() = 'DIRECTOR'
$$;
REVOKE ALL ON FUNCTION app.sealed_letter(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.sealed_letter(uuid) TO legarec_staff;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;

-- Retention: the original goes with what its case holds about the debtor. A new version of app.forget_case(), still owned
-- by legarec_forgetter, with its rights on the table.
CREATE POLICY forgetter_all ON sealed_letters TO legarec_forgetter USING (true) WITH CHECK (true);
GRANT SELECT (case_id), DELETE ON sealed_letters TO legarec_forgetter;
GRANT CREATE ON SCHEMA app TO legarec_forgetter;
SET LOCAL ROLE legarec_forgetter;
CREATE OR REPLACE FUNCTION app.forget_case(target uuid) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  debtor_name text;
  given_name text;
  contact text;
BEGIN
  DELETE FROM public.case_contact_events WHERE case_id = target;
  -- The history stays without names (question 169): what was typed goes, a title that names the debtor or the person to
  -- reach is replaced, who of the team acted stays (question 132).
  SELECT nullif(btrim(d.name), ''), nullif(btrim(c.deposited_name), ''), nullif(btrim(c.contact_name), '') INTO debtor_name, given_name, contact
  FROM public.cases c JOIN public.debtors d ON d.id = c.debtor_id WHERE c.id = target;
  -- Names compared without accents, signs nor legal forms (« SARL Dupont » finds « Dupont »).
  UPDATE public.case_events e SET detail = NULL,
    title = CASE WHEN EXISTS (SELECT 1 FROM unnest(ARRAY[debtor_name, given_name, contact]) AS n(value)
        WHERE length(app.plain_name(n.value)) >= 3 AND strpos(app.plain_name(e.title), app.plain_name(n.value)) > 0) THEN 'Événement du dossier' ELSE e.title END
  WHERE e.case_id = target;
  -- The original of a letter that carried the code (question 118), before the copy it belongs to.
  DELETE FROM public.sealed_letters WHERE case_id = target;
  -- What left for the debtor (lot Q), before the coordinates it points at: whom it reached goes.
  DELETE FROM public.sendings WHERE case_id = target;
  -- The calls (lot T): who answered, what was said and promised go with the case.
  DELETE FROM public.calls WHERE case_id = target;
  DELETE FROM public.case_contacts WHERE case_id = target;
  DELETE FROM public.portal_message_attachments WHERE case_id = target;
  DELETE FROM public.portal_messages WHERE case_id = target;
  DELETE FROM public.planned_reminders WHERE case_id = target;
  DELETE FROM public.debtor_links WHERE case_id = target;
  DELETE FROM public.ai_suggestions WHERE case_id = target;
  DELETE FROM public.litigation_files WHERE case_id = target;
  -- The plans and the payments stay; who accepted from where, why the firm decided, why a cheque bounced, go.
  UPDATE public.payment_plans SET accepted_ip = NULL WHERE case_id = target AND accepted_ip IS NOT NULL;
  UPDATE public.plan_approvals SET reason = NULL WHERE case_id = target AND reason IS NOT NULL;
  UPDATE public.payments SET bounce_reason = NULL WHERE case_id = target AND bounce_reason IS NOT NULL;
  -- The attachments, but the pieces of accounting (receipts, signed plans): their files go with the next purge.
  UPDATE public.documents d SET title = 'Pièce supprimée', original_name = 'piece-supprimee', purged_at = now(), visible_to_debtor = false,
    shared_with_creditor_at = NULL, shared_by = NULL
  WHERE d.case_id = target AND d.purged_at IS NULL AND d.retention_class = 'CASE'
    AND NOT EXISTS (SELECT 1 FROM public.receipts r WHERE r.document_id = d.id)
    AND NOT EXISTS (SELECT 1 FROM public.payment_plans p WHERE p.document_id = d.id);
  UPDATE public.cases c SET debtor_siret = NULL, debtor_address = NULL, debtor_postal_code = NULL, debtor_city = NULL, contact_name = NULL,
    contact_title = NULL, external_reference = NULL, deposited_name = NULL, anonymized_at = now()
  WHERE c.id = target;
END
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_forgetter;
