-- The transactional e-mails become templates of the firm (request of the user, 13/12/2026: « Mettre en place Handlebars.js
-- pour … Email-transactionnels », lot H3): their versions are kept here, as those of the letters, under the code
-- `email:<name of the kit>`; the files of the kit are never rewritten, they are version 1 and what leaves when nothing is
-- published. The e-mails of security keep the text of the kit (question 459): no version of theirs is ever kept, whoever
-- asks. Imported, submitted and published by the same functions, with the same rights, as any other template.
ALTER TABLE template_versions DROP CONSTRAINT template_versions_template_code_check;
ALTER TABLE template_versions ADD CONSTRAINT template_versions_template_code_check CHECK (
  template_code ~ '^(email:)?[a-z0-9-]{1,40}$'
  AND template_code !~ '^email:(staff-password-reset|creditor-password-reset|staff-invitation|creditor-invitation|email-verification|staff-2fa-enabled|staff-new-device|plan-signature-code|reminder-[0-9]+)$'
);
