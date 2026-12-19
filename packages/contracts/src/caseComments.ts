import { z } from 'zod';
import { atMost, ID_MAX } from './limits';

// ---------------------------------------------------------------- « Commentaires » of a case (17/12/2026)

/**
 * Internal comments of the team on a case: on the debtor in general, or on one invoice of the case. Read by whoever reads
 * the case, written by whoever acts on it, changed or deleted by their author alone. Never shown to the
 * debtor, never in an e-mail, an export or a prompt of the AI; the creditor reads only those a collaborator chose one by one
 * for the file prepared for it (question 485, `creditorFiles.ts`).
 */
export const CASE_COMMENT_MAX = 2000;
const commentText = z
  .string()
  .trim()
  .min(1, { error: 'Écrivez le commentaire.' })
  .max(CASE_COMMENT_MAX, atMost(CASE_COMMENT_MAX))
  // Plain text: no markup is ever read as such, and none is kept.
  .refine((text) => !/<\/?[a-z][^>]*>/iu.test(text), { error: 'Écrivez du texte simple, sans balise HTML.' });

/** `invoiceId` null: about the debtor in general; else one invoice of the case. */
/** Colleagues cited at most in one comment. */
export const CASE_COMMENT_MENTIONS_MAX = 20;
/**
 * The colleagues cited with « @ » (19/12/2026): told by a notification. Their names are in the text as they read; their ids
 * only here, never stored with the comment.
 */
const mentions = z.array(z.string().min(1).max(ID_MAX)).max(CASE_COMMENT_MENTIONS_MAX, atMost(CASE_COMMENT_MENTIONS_MAX)).optional();
export const caseCommentBody = z.object({ invoiceId: z.string().min(1).max(ID_MAX).nullable(), text: commentText, mentions });
export type CaseCommentBody = z.infer<typeof caseCommentBody>;
/** « Modifier »: the text only; the target stays. */
export const caseCommentChange = z.object({ text: commentText, mentions });
/** « Supprimer », then the « Annuler » of its toast (`deleted` false). */
export const caseCommentDeletion = z.object({ deleted: z.boolean() });
export const caseCommentCreated = z.object({ id: z.string() });

export const caseCommentItem = z.object({
  id: z.string(),
  /** Null: « Le débiteur ». */
  invoiceId: z.string().nullable(),
  invoiceNumber: z.string().nullable(),
  text: z.string(),
  author: z.string(),
  /** « pour le compte de » the Director, when the delegated Developer wrote it. */
  onBehalfOf: z.string().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  editedAt: z.iso.datetime({ offset: true }).nullable(),
  /** Written by the person who reads: they may change or delete it, on a case they act on. */
  mine: z.boolean(),
});
export type CaseCommentItem = z.infer<typeof caseCommentItem>;
/** The comments of a case, the latest first, with the invoices they may target and whether the reader may write. */
export const caseComments = z.object({
  canWrite: z.boolean(),
  invoices: z.array(z.object({ id: z.string(), number: z.string() })),
  /** Who may be cited with « @ »: the active colleagues who read the case, oneself apart; empty for who cannot write. */
  colleagues: z.array(z.object({ id: z.string(), name: z.string() })),
  items: z.array(caseCommentItem),
});
export type CaseComments = z.infer<typeof caseComments>;
