import { z } from 'zod';
import { ID_MAX } from './limits';

// ---------------------------------------------------------------- « Dossier remis au créancier » (question 485, 18/12/2026)

/** Internal comments one file may carry at most. */
export const CREDITOR_FILE_COMMENTS_MAX = 100;
/**
 * « Préparer le dossier pour le créancier »: the internal comments chosen one by one, none by default. `editedAt` is the one
 * shown with the comment: one changed or deleted since is refused (409 CHANGED), so that nothing unread is written.
 */
export const creditorFileBody = z.object({
  comments: z
    .array(z.object({ id: z.string().min(1).max(ID_MAX), editedAt: z.iso.datetime({ offset: true }).nullable() }))
    .max(CREDITOR_FILE_COMMENTS_MAX, { error: `${CREDITOR_FILE_COMMENTS_MAX} commentaires au plus.` })
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length, { error: 'Un commentaire est choisi deux fois.' }),
});
export type CreditorFileBody = z.infer<typeof creditorFileBody>;
export const creditorFileAsked = z.object({ id: z.string() });

/** Why the file was not written: a value of the firm between brackets, or a comment changed meanwhile. */
export const creditorFileFailure = z.enum(['FIRM_INCOMPLETE', 'CHANGED']);
export const CREDITOR_FILE_FAILURES: Record<z.infer<typeof creditorFileFailure>, string> = {
  FIRM_INCOMPLETE: 'Des valeurs du cabinet sont encore vides ou entre crochets (Paramètres › Cabinet) : complétez-les avant de préparer le dossier.',
  CHANGED: 'Un commentaire choisi a été modifié ou supprimé : relisez les commentaires, puis recommencez.',
};
/** Where the file stands; `documentId` once it is among the documents of the case, not shared yet. */
export const creditorFileState = z.object({
  status: z.enum(['PENDING', 'READY', 'FAILED']),
  failure: creditorFileFailure.nullable(),
  documentId: z.string().nullable(),
});
export type CreditorFileState = z.infer<typeof creditorFileState>;
/** « 2 commentaires internes inclus », as the document and the confirmation of its sharing say it. */
export const creditorFileComments = (count: number) =>
  count === 0 ? 'Aucun commentaire interne inclus' : `${count} ${count > 1 ? 'commentaires internes inclus' : 'commentaire interne inclus'}`;
