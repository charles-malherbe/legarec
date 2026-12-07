import { z } from 'zod';
import { atMost, ID_MAX } from './limits';

// ---------------------------------------------------------------- Requests to the creditor (lot T, then « Demandes », 07/12/2026)

/**
 * What the firm asks the creditor from a case. The request waits in the tab « Demandes » of the creditor's space, where
 * the creditor answers it (question 261); an e-mail only says that one waits. The space has no messaging (question 162).
 */
export const creditorRequestTopic = z.enum(['MISSING_ATTACHMENT', 'PLAN_AGREEMENT', 'OTHER']);
export type CreditorRequestTopic = z.infer<typeof creditorRequestTopic>;
export const CREDITOR_REQUEST_TOPICS: Record<CreditorRequestTopic, string> = {
  MISSING_ATTACHMENT: 'Pièce manquante',
  PLAN_AGREEMENT: 'Accord sur un échéancier',
  OTHER: 'Autre demande',
};
/** A cancelled request is shown to nobody: only these two are. */
export const creditorRequestState = z.enum(['OPEN', 'ANSWERED']);
export type CreditorRequestState = z.infer<typeof creditorRequestState>;
export const CREDITOR_REQUEST_STATES: Record<CreditorRequestState, string> = { OPEN: 'En attente de réponse', ANSWERED: 'Répondue' };
/** Files of one answer, at most. */
export const ANSWER_FILES_MAX = 10;

/** `accounts`: the number of accounts of the creditor's space told, shown in the confirmation; another number since, it is refused (409). */
export const creditorRequestBody = z.object({
  topic: creditorRequestTopic,
  text: z.string().trim().min(1, { error: 'Écrivez votre demande.' }).max(5000, atMost(5000)),
  accounts: z.number().int().min(1).max(1000),
});
/** « Annuler la demande », and the « Annuler » of the toast that follows (`cancelled` false: the request waits again). */
export const creditorRequestCancel = z.object({ cancelled: z.boolean() });

/** A request of a case, as the team reads it on the case: open ones first, then those answered. */
export const creditorRequestItem = z.object({
  id: z.string(),
  topic: creditorRequestTopic,
  text: z.string(),
  /** Who asked, and the day (`2026-12-07`). */
  author: z.string(),
  askedOn: z.iso.date(),
  state: creditorRequestState,
  /** `files`: how many files came with it, filed in the documents of the case. */
  answer: z.object({ text: z.string(), author: z.string(), on: z.iso.date(), files: z.number().int().nonnegative() }).nullable(),
});
export type CreditorRequestItem = z.infer<typeof creditorRequestItem>;

/** A request in the tab « Demandes » of the creditor: open ones first, then those answered. `closed`: its case is, nothing can be answered. */
export const portalRequest = z.object({
  id: z.string(),
  reference: z.string(),
  debtor: z.string(),
  topic: creditorRequestTopic,
  text: z.string(),
  askedOn: z.iso.date(),
  state: creditorRequestState,
  closed: z.boolean(),
  answer: z.object({ text: z.string(), on: z.iso.date(), files: z.number().int().nonnegative() }).nullable(),
});
export type PortalRequest = z.infer<typeof portalRequest>;
export const portalRequests = z.object({ items: z.array(portalRequest) });
/** The answer of the creditor: a text, and the files sent before through « POST /portal/attachments ». */
export const portalRequestAnswer = z.object({
  text: z.string().trim().min(1, { error: 'Écrivez votre réponse.' }).max(5000, atMost(5000)),
  attachments: z.array(z.string().min(1).max(ID_MAX)).max(ANSWER_FILES_MAX),
});
