import { z } from 'zod';
import { atMost, ID_MAX } from './limits';

// ---------------------------------------------------------------- Requests to the creditor (lot T, then « Demandes », 07/12/2026)

/**
 * What the firm asks the creditor from a case. The request waits in the tab « Demandes » of the creditor's space, where
 * the creditor answers it (question 261); an e-mail only says that one waits. The space has no messaging (question 162).
 */
export const creditorRequestTopic = z.enum(['MISSING_ATTACHMENT', 'PLAN_AGREEMENT', 'OTHER', 'ADDRESS_CHECK']);
export type CreditorRequestTopic = z.infer<typeof creditorRequestTopic>;
export const CREDITOR_REQUEST_TOPICS: Record<CreditorRequestTopic, string> = {
  MISSING_ATTACHMENT: 'Pièce manquante',
  PLAN_AGREEMENT: 'Accord sur un échéancier',
  OTHER: 'Autre demande',
  ADDRESS_CHECK: 'Adresse à vérifier',
};
/** What a colleague may ask: « Adresse à vérifier » is asked by the application alone, when a letter came back (question 340). */
export const askedTopic = z.enum(['MISSING_ATTACHMENT', 'PLAN_AGREEMENT', 'OTHER']);
export type AskedTopic = z.infer<typeof askedTopic>;
/** The text of the request the application asks when a letter came back (question 340): nothing of the address itself. */
export const ADDRESS_CHECK_REQUEST =
  'Un courrier adressé au débiteur nous est revenu : l’adresse dont nous disposons semble erronée. Si vous connaissez une adresse plus récente (siège, établissement ou domicile), indiquez-la en réponse ; sinon, dites-le simplement.';
/**
 * Where a request waits: the creditor's space, or, when that space has no active account, an e-mail to the main contact
 * of the creditor, which carries the request itself (question 351).
 */
export const creditorRequestChannel = z.enum(['SPACE', 'EMAIL']);
export type CreditorRequestChannel = z.infer<typeof creditorRequestChannel>;
/** A cancelled request is shown to nobody: only these two are. */
export const creditorRequestState = z.enum(['OPEN', 'ANSWERED']);
export type CreditorRequestState = z.infer<typeof creditorRequestState>;
export const CREDITOR_REQUEST_STATES: Record<CreditorRequestState, string> = { OPEN: 'En attente de réponse', ANSWERED: 'Répondue' };
/** Files of one answer, at most. */
export const ANSWER_FILES_MAX = 10;

/**
 * `accounts`: the number of accounts of the creditor's space told, shown in the confirmation; another number since, it is
 * refused (409). 0 with `contact`: the main contact of the creditor the confirmation named, sent the request by e-mail
 * (question 351); another one since, refused (409).
 */
export const creditorRequestBody = z
  .object({
    topic: askedTopic,
    text: z.string().trim().min(1, { error: 'Écrivez votre demande.' }).max(5000, atMost(5000)),
    accounts: z.number().int().min(0).max(1000),
    contact: z.string().min(1).max(ID_MAX).optional(),
    /** The draft of the assistant shown for this request (22/12/2026), and whether it was applied: its journal says what became of it. */
    draft: z.object({ id: z.string().min(1).max(ID_MAX), applied: z.boolean() }).optional(),
  })
  .refine((body) => (body.accounts === 0) === (body.contact !== undefined), { path: ['contact'] });
/**
 * « Rédiger avec l'IA » (22/12/2026): what is asked, and what the colleague typed in « Message », a few words or a first
 * text. The topic says enough for a missing attachment or a plan; another request has to be noted.
 */
export const CREDITOR_REQUEST_NOTE_MAX = 2000;
export const creditorRequestAsk = z
  .object({ topic: askedTopic, note: z.string().trim().max(CREDITOR_REQUEST_NOTE_MAX, atMost(CREDITOR_REQUEST_NOTE_MAX)) })
  .refine((body) => body.topic !== 'OTHER' || body.note.length >= 10, {
    path: ['note'],
    error: 'Notez en quelques mots ce que vous demandez : l’IA part de votre texte.',
  });
export const creditorRequestAsked = z.object({ id: z.string() });
/** One's own draft, watched by the screen after asking: `waiting` until the worker answered. */
export const creditorRequestSuggestion = z.object({
  waiting: z.boolean(),
  last: z.object({ outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']), text: z.string().nullable() }).nullable(),
});
/**
 * « Annuler la demande », confirmed first (question 353). `cancelled` false puts it back to wait: kept by the API, no
 * screen asks it any more.
 */
export const creditorRequestCancel = z.object({ cancelled: z.boolean() });

/** A request of a case, as the team reads it on the case: open ones first, then those answered. */
export const creditorRequestItem = z.object({
  id: z.string(),
  topic: creditorRequestTopic,
  text: z.string(),
  /** Who asked, and the day (`2026-12-07`); null when the application asked it (question 340). */
  author: z.string().nullable(),
  askedOn: z.iso.date(),
  state: creditorRequestState,
  channel: creditorRequestChannel,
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
