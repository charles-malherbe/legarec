import { z } from 'zod';
import { ID_MAX } from './limits';
import type { Session } from './roles';

/**
 * The letters sent through MySendingBox outside Legarec (request of the user, 13/12/2026: « Récupérer les courriers déjà
 * envoyés par MySendingBox et les associer aux débiteurs existants »): read by « Importer depuis MySendingBox » of Documents ›
 * Suivi des courriers, then matched with a case, by the import itself when one case only has the same name and the same
 * postal code (question 452; its company too, words in any order, the street to tell two cases apart: 14/12/2026),
 * otherwise by a person. The Director and the Responsable du recouvrement, and the Developer for
 * the Director under the administrative delegation.
 */

/** The oldest day an import may start from: MySendingBox keeps no letter of an older account. */
export const LETTER_IMPORT_FIRST_DAY = '2015-01-01';
/** Cases proposed for a letter, at most. */
export const LETTER_IMPORT_SUGGESTIONS = 3;
/** Letters listed at once, the most recent first. */
export const LETTER_IMPORTS_SHOWN = 200;

/** « Importer depuis MySendingBox »: from which day (`2026-01-01`); never a day to come. */
export const letterImportAsk = z.object({ since: z.iso.date() });

/** A case proposed for a letter: same postal code, the closest names first. */
export const letterImportCase = z.object({
  id: z.string(),
  reference: z.string(),
  /** The SIRET of the debtor, shown before the number of the case (`caseLabel`); null for a person. */
  siret: z.string().nullable().optional(),
  debtor: z.string(),
  creditor: z.string(),
});
export type LetterImportCase = z.infer<typeof letterImportCase>;

export const letterImportItem = z.object({
  id: z.string(),
  /** Sent on « 05/11/2026 ». */
  date: z.string(),
  channel: z.enum(['LETTER', 'REGISTERED_LETTER']),
  /** To whom it went, as MySendingBox kept it; null when it kept nothing. */
  recipient: z.string().nullable(),
  /** The company of the address, when MySendingBox kept a name too (14/12/2026). */
  company: z.string().nullable(),
  line: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  /** The number La Poste tracks a registered letter by. */
  tracking: z.string().nullable(),
  /** Delivered on « 07/11/2026 », as MySendingBox said it. */
  delivered: z.string().nullable(),
  /** Made up outside « Production » (Paramètres techniques › Courriers): nothing was posted. */
  simulated: z.boolean(),
  suggestions: z.array(letterImportCase).max(LETTER_IMPORT_SUGGESTIONS),
});
export type LetterImportItem = z.infer<typeof letterImportItem>;
/**
 * Where an import stands (13/12/2026): asked, running, done, failed, or stalled (asked or running for over an hour: the
 * worker stopped meanwhile).
 */
export const LETTER_IMPORT_RUN_STATES = ['ASKED', 'RUNNING', 'DONE', 'FAILED', 'STALLED'] as const;
export const letterImportRun = z.object({
  state: z.enum(LETTER_IMPORT_RUN_STATES),
  /** Letters sent from « 13/12/2025 ». */
  since: z.string(),
  /** Asked « 13/12/2026 à 23:05 ». */
  askedAt: z.string(),
  /** Ended « 13/12/2026 à 23:07 », once done or failed. */
  finishedAt: z.string().nullable(),
  /** Letters read at MySendingBox (on paper, not sent by Legarec), new ones among them, matched by the import itself. */
  read: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  matched: z.number().int().nonnegative(),
  /** Letters still waiting from an earlier import, matched by this one (14/12/2026). */
  earlier: z.number().int().nonnegative(),
  /** Why it failed: `NO_PROVIDER_KEY`, `PROVIDER_KEY_REFUSED`, `PROVIDER_BUSY`, `PROVIDER_UNREACHABLE`, `PROVIDER_FAILED`… */
  failure: z.string().max(40).nullable(),
});
export type LetterImportRun = z.infer<typeof letterImportRun>;
/** « Courriers importés à rattacher »: those waiting for a person, the most recent first, and where the last import stands. */
export const letterImports = z.object({
  items: z.array(letterImportItem),
  /** All those waiting, beyond the ones listed. */
  total: z.number().int(),
  /** The last import asked, by anyone who may import; none yet: null. */
  run: letterImportRun.nullable(),
});
export type LetterImports = z.infer<typeof letterImports>;

/** « Rattacher à… » a case, or « Ignorer » (`ignored: false`: back among those to match, « Annuler » of its message). */
export const letterImportDecision = z
  .object({ caseId: z.string().min(1).max(ID_MAX).optional(), ignored: z.boolean().optional() })
  .refine((body) => (body.caseId === undefined) !== (body.ignored === undefined), {
    error: 'Choisissez un dossier, ou ignorez ce courrier.',
    path: ['caseId'],
  });

/** « Importé »: the badge of a letter read from MySendingBox, in Suivi des courriers and on the case. */
export const IMPORTED_LETTER_LABEL = 'Importé';

/**
 * Who imports the letters of MySendingBox and matches them: the Director, the Responsable du recouvrement, and the Developer
 * for the Director under the administrative delegation. The API decides, case by case.
 */
export function importsLetters(actor: Pick<Session, 'role' | 'activeDelegations' | 'userId'>): boolean {
  return actor.role === 'DIRECTOR' || actor.role === 'COLLECTION_MANAGER' || actor.role === 'DEVELOPER';
}
