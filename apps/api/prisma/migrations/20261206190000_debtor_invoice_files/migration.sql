-- « Télécharger » de chaque facture concernée, sur le portail paiement (lot S, question 271). Le document importé qui porte
-- le numéro d'une seule facture d'un seul dossier y est rattaché ; le débiteur de ce dossier ouvert le télécharge, une fois
-- analysé par ClamAV et jamais s'il porte le code d'accès, sous un nom neutre que choisit l'API.

-- The invoice a document copies, of its own case: the composite key keeps both on the same case.
ALTER TABLE documents ADD COLUMN invoice_id uuid;
ALTER TABLE documents ADD CONSTRAINT documents_invoice FOREIGN KEY (invoice_id, case_id) REFERENCES case_invoices (id, case_id);
CREATE INDEX documents_invoice ON documents (invoice_id) WHERE invoice_id IS NOT NULL;
GRANT SELECT (invoice_id), INSERT (invoice_id) ON documents TO legarec_staff;
GRANT SELECT (category, invoice_id) ON documents TO legarec_definer;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;

-- The copy of an invoice of the debtor of the session, on one of its open cases: the last clean document attached to it,
-- never one that carries the access code. Its key never leaves the API.
CREATE FUNCTION app.debtor_invoice_file(target_case uuid, target_invoice uuid, OUT storage_key text, OUT kind document_kind, OUT number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF app.actor_kind() IS DISTINCT FROM 'DEBTOR' OR app.debtor_id() IS NULL THEN
    PERFORM app.refuse('42501');
  END IF;
  SELECT d.storage_key, d.kind, i.number INTO storage_key, kind, number
  FROM public.documents d
    JOIN public.case_invoices i ON i.id = d.invoice_id AND i.case_id = d.case_id
    JOIN public.cases c ON c.id = d.case_id
  WHERE d.invoice_id = target_invoice AND d.case_id = target_case AND d.category = 'INVOICE'
    AND d.scan_status = 'CLEAN' AND NOT d.contains_access_code AND d.purged_at IS NULL
    AND c.debtor_id = app.debtor_id() AND c.first_letter_on IS NOT NULL AND c.closed_on IS NULL AND c.anonymized_at IS NULL
  ORDER BY d.created_at DESC
  LIMIT 1;
  IF NOT FOUND THEN
    PERFORM app.refuse('LG404');
  END IF;
END
$$;

REVOKE ALL ON FUNCTION app.debtor_invoice_file(uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.debtor_invoice_file(uuid, uuid) TO legarec_debtor;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
