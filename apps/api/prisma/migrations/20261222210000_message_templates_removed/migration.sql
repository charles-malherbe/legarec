-- Three texts of « Nouveau message » leave (request of the user, 22/12/2026): « Relance amiable n°1 », « Confirmation de
-- promesse », « Avis sur un échéancier ». Texts offered to a collaborator only: the automatic reminders have their own models.
-- Past the policies for this statement alone (no role writes this table); forced again at once.
ALTER TABLE message_templates NO FORCE ROW LEVEL SECURITY;
DELETE FROM message_templates WHERE id IN ('amiable', 'promesse', 'accord');
ALTER TABLE message_templates FORCE ROW LEVEL SECURITY;
