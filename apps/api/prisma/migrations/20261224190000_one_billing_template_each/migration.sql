-- Un seul modèle de facture, de devis, d'avoir et de contrat (demande de l'utilisateur du 24/12/2026 : « Ne laisser qu'un modèle
-- de facture, qu'un modèle de devis, qu'un modèle d'avoir et qu'un modèle de contrats »).
--   * Facture : fac-com, pour les commissions comme pour les factures saisies à la main ; fac-frais et fac-forfait quittent le
--     catalogue. Devis : dev-amiable. Contrat : con-convention. Avoir : « avoir », nouveau, au lieu du modèle de la facture corrigée.
--   * Un document déjà émis ne change jamais : il garde la version de son émission (template_version_id). Un avoir émis avant
--     aujourd'hui sans version gardée s'imprime toujours comme la facture ; ceux d'après portent « template » dans leur instantané.
--   * Les modèles de Facturation ajoutés par le cabinet sont masqués, jamais supprimés : ils peuvent être réaffichés.

ALTER TABLE hidden_templates NO FORCE ROW LEVEL SECURITY;
ALTER TABLE template_versions NO FORCE ROW LEVEL SECURITY;
ALTER TABLE custom_templates NO FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_drafts NO FORCE ROW LEVEL SECURITY;
ALTER TABLE commercial_documents NO FORCE ROW LEVEL SECURITY;
ALTER TABLE credit_note_drafts NO FORCE ROW LEVEL SECURITY;

-- The four that stay are offered again; the two that leave are no longer « hidden ».
DELETE FROM hidden_templates WHERE code IN ('fac-com', 'fac-frais', 'fac-forfait', 'dev-amiable', 'con-convention');
ALTER TABLE hidden_templates DROP CONSTRAINT hidden_templates_code_check;
ALTER TABLE hidden_templates ADD CONSTRAINT hidden_templates_code_check CHECK (
  code ~ '^perso-[0-9a-f]{12}$'
  OR code IN ('amiable', 'ferme', 'demeure', 'echeancier', 'attestation', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms',
    'fac-com', 'dev-amiable', 'con-convention', 'avoir')
);
INSERT INTO hidden_templates (code, hidden_by, on_behalf_of_id)
SELECT t.code, t.created_by, t.on_behalf_of_id FROM custom_templates t
WHERE t.kind IN ('INVOICE', 'QUOTE', 'CONTRACT', 'CREDIT_NOTE') AND t.removed_at IS NULL
ON CONFLICT (code) DO NOTHING;
-- Nothing is left to validate for a template no page shows any more.
UPDATE template_versions SET state = 'CANCELLED', updated_at = now()
WHERE template_code IN ('fac-frais', 'fac-forfait') AND state IN ('IMPORTED', 'RESTORED', 'WAITING');
-- A draft written from a template of the firm goes on with the one of its kind: its lines and its terms do not change.
UPDATE invoice_drafts SET template_id = 'forfait' WHERE template_id LIKE 'perso-%';
UPDATE commercial_documents SET template_id = CASE WHEN kind = 'QUOTE' THEN 'amiable' ELSE 'convention' END
WHERE number IS NULL AND template_id LIKE 'perso-%';
UPDATE credit_note_drafts SET template_id = NULL WHERE template_id IS NOT NULL;

ALTER TABLE hidden_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE template_versions FORCE ROW LEVEL SECURITY;
ALTER TABLE custom_templates FORCE ROW LEVEL SECURITY;
ALTER TABLE invoice_drafts FORCE ROW LEVEL SECURITY;
ALTER TABLE commercial_documents FORCE ROW LEVEL SECURITY;
ALTER TABLE credit_note_drafts FORCE ROW LEVEL SECURITY;

-- A credit note keeps the version of its own template in service; without one, its snapshot says it prints with the catalogue's.
CREATE OR REPLACE FUNCTION app.pin_billing_template() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, public, pg_temp AS $$
BEGIN
  IF NEW.template_version_id IS NULL THEN
    IF NEW.kind = 'CREDIT_NOTE' THEN
      NEW.template_version_id := (SELECT v.id FROM public.template_versions v WHERE v.template_code = 'avoir' AND v.state = 'PUBLISHED');
      IF NEW.template_version_id IS NULL THEN
        NEW.snapshot := coalesce(NEW.snapshot, '{}'::jsonb) || '{"template": "avoir"}'::jsonb;
      END IF;
    ELSIF NEW.due_on IS NULL THEN
      -- An invoice of commission, written by the validation of the remittances.
      NEW.template_version_id := (SELECT v.id FROM public.template_versions v WHERE v.template_code = 'fac-com' AND v.state = 'PUBLISHED');
    END IF;
  END IF;
  RETURN NEW;
END
$$;

GRANT CREATE ON SCHEMA app TO legarec_definer;
SET LOCAL ROLE legarec_definer;
-- The two former models of an invoice typed by hand are the one invoice.
CREATE OR REPLACE FUNCTION app.template_in_service(code text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
  SELECT v.id FROM public.template_versions v
  WHERE v.template_code = CASE WHEN template_in_service.code IN ('fac-frais', 'fac-forfait') THEN 'fac-com' ELSE template_in_service.code END AND v.state = 'PUBLISHED'
$$;
RESET ROLE;
REVOKE CREATE ON SCHEMA app FROM legarec_definer;
