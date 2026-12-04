-- « Envoyer » of a document (Documents, lot Q, question 210): a PDF of a case, posted as it is by MySendingBox as a plain
-- letter to the postal address of the case. One line of `sendings` like any letter, counted in the cap of the debtor; its
-- template says it is a document, and the worker names the document when it takes the line.

ALTER TABLE sendings DROP CONSTRAINT sendings_template_check;
ALTER TABLE sendings ADD CONSTRAINT sendings_template_check
  CHECK (template IN ('FRIENDLY', 'FIRM', 'FORMAL_NOTICE', 'PAYMENT_PLAN', 'CLEARANCE', 'INSTALLMENT', 'DOCUMENT'));
