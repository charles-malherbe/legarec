-- « Mentions » in the comments of a case (request of the user, 19/12/2026: « Ajouter Mentions Mantine dans texte », answer
-- « Commentaires, avec avis »). COMMENT_MENTION: the notice told to a colleague cited with « @ ». A value of its own
-- migration: the next one uses it.
ALTER TYPE notification_kind ADD VALUE 'COMMENT_MENTION';
