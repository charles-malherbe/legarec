-- « Nouveau message » (22/12/2026): templates proposed by whom one writes to, and a subject proposed by the assistant.

-- ---------------------------------------------------------------- Templates
-- Whom a text is written to: the debtor of a case, or a creditor of the firm.
ALTER TABLE message_templates ADD COLUMN audience text NOT NULL DEFAULT 'DEBTOR' CHECK (audience IN ('DEBTOR', 'CREDITOR'));
ALTER TABLE message_templates ALTER COLUMN audience DROP DEFAULT;
GRANT SELECT (audience) ON message_templates TO legarec_staff;
-- Past the policies for these two statements alone (no role writes this table); forced again below.
ALTER TABLE message_templates NO FORCE ROW LEVEL SECURITY;
-- The space was renamed on 20/12/2026.
UPDATE message_templates SET text = replace(text, 'votre espace débiteur', 'votre espace paiement') WHERE text LIKE '%votre espace débiteur%';
INSERT INTO message_templates (id, use, audience, name, subject, text, position) VALUES
  ('contact', 'NEW', 'DEBTOR', 'Prise de contact', 'Votre dossier',
   E'Bonjour,\n\nNous cherchons à vous joindre au sujet de votre dossier. Pouvez-vous nous indiquer un numéro de téléphone et un moment où vous appeler ?', 7),
  ('justificatif', 'NEW', 'DEBTOR', 'Demande de justificatif', 'Justificatif de votre paiement',
   E'Bonjour,\n\nVous nous avez indiqué avoir réglé. Pouvez-vous nous transmettre le justificatif du paiement (avis de virement ou copie du chèque), avec sa date et son montant ?', 8),
  ('point', 'NEW', 'CREDITOR', 'Point sur les dossiers', 'Point sur vos dossiers',
   E'Bonjour,\n\nNous vous proposons de faire le point sur les dossiers que vous nous avez confiés. Quel moment vous conviendrait pour en parler ?', 9),
  ('piece', 'NEW', 'CREDITOR', 'Demande de pièce', 'Pièce à nous transmettre',
   E'Bonjour,\n\nPour poursuivre le recouvrement, nous avons besoin d’une pièce : facture, bon de commande ou bon de livraison signé. Pouvez-vous nous la transmettre ?', 10),
  ('accord', 'NEW', 'CREDITOR', 'Avis sur un échéancier', 'Votre avis sur un échéancier',
   E'Bonjour,\n\nUn de vos débiteurs demande à régler en plusieurs mensualités. Pouvez-vous nous dire si le principe vous convient ? Nous lui répondrons après votre avis.', 11);
ALTER TABLE message_templates FORCE ROW LEVEL SECURITY;

-- ---------------------------------------------------------------- Subject proposed by the assistant (docs/ia.md)
ALTER TYPE ai_feature ADD VALUE 'EMAIL_SUBJECT';

-- The message whose subject is asked: kept until the worker read it (a task carries identifiers only), then removed by it; a
-- day at most otherwise. Never in the journal. As `creditor_request_asks`.
CREATE TABLE email_subject_asks (
  id uuid PRIMARY KEY DEFAULT app.uuid_v7(),
  case_id uuid NOT NULL,
  creditor_id uuid NOT NULL,
  asked_by uuid NOT NULL DEFAULT app.user_id() REFERENCES users (id),
  text text NOT NULL CHECK (length(text) BETWEEN 1 AND 5000),
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  FOREIGN KEY (case_id, creditor_id) REFERENCES cases (id, creditor_id)
);
CREATE INDEX email_subject_asks_case ON email_subject_asks (case_id);
CREATE INDEX email_subject_asks_asked_by ON email_subject_asks (asked_by);
CALL app.secure('email_subject_asks');
-- One's own only, on a case one acts on.
CREATE POLICY staff_own ON email_subject_asks TO legarec_staff
  USING (asked_by = (SELECT app.user_id()))
  WITH CHECK (asked_by = (SELECT app.user_id()) AND case_id IN (SELECT c.id FROM cases c WHERE app.can_act_on_case(c.officer_id)));
GRANT SELECT (id, case_id, asked_by, created_at), INSERT (case_id, creditor_id, text), DELETE ON email_subject_asks TO legarec_staff;
CREATE POLICY case_not_forgotten_add ON email_subject_asks AS RESTRICTIVE FOR INSERT TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  WITH CHECK (app.case_writable(case_id));
CREATE POLICY case_not_forgotten_change ON email_subject_asks AS RESTRICTIVE FOR UPDATE TO legarec_staff, legarec_partner, legarec_debtor, legarec_worker
  USING (app.case_writable(case_id));
CREATE POLICY worker_all ON email_subject_asks TO legarec_worker USING (true) WITH CHECK (true);
GRANT SELECT (id, case_id, asked_by, text, created_at), DELETE ON email_subject_asks TO legarec_worker;
CREATE POLICY retention_purge ON email_subject_asks FOR DELETE TO legarec_retention USING (created_at < now() - interval '1 day');
CREATE POLICY retention_read ON email_subject_asks FOR SELECT TO legarec_retention USING (true);
GRANT SELECT (id, created_at), DELETE ON email_subject_asks TO legarec_retention;

ALTER TABLE ai_suggestions DROP CONSTRAINT ai_suggestions_ask;
ALTER TABLE ai_suggestions ADD CONSTRAINT ai_suggestions_ask CHECK ((ask_id IS NOT NULL) = (feature::text IN ('CREDITOR_REQUEST_DRAFT', 'EMAIL_SUBJECT')));
