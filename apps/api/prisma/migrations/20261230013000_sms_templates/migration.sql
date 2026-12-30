-- Sept modèles de SMS au choix dans la page SMS (textes validés par l'utilisateur le 30/12/2026) : ils rejoignent le catalogue,
-- et peuvent donc être masqués comme les autres.
ALTER TABLE hidden_templates DROP CONSTRAINT hidden_templates_code_check;
ALTER TABLE hidden_templates ADD CONSTRAINT hidden_templates_code_check CHECK (
  code ~ '^perso-[0-9a-f]{12}$'
  OR code IN ('amiable', 'ferme', 'demeure', 'echeancier', 'attestation', 'rappel', 'relance-email-1', 'relance-email-2', 'relance-email-3', 'sms',
    'fac-com', 'dev-amiable', 'con-convention', 'avoir',
    'sms-premier', 'sms-rappel', 'sms-silence', 'sms-promesse', 'sms-echeance', 'sms-echeance-manquee', 'sms-appel')
);
