-- « Envoyer » of Documents (question 210): the line names its document as soon as it is asked for, so that a letter which
-- fails before the worker takes it is still told in the history of that document, with its reason. The foreign key keeps
-- the document in the case of the line; the worker writes the same value when it takes the line.
GRANT INSERT (document_id) ON sendings TO legarec_staff;
