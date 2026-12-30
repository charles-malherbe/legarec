import { z } from 'zod';
import { LETTER_IMPORT_RUN_STATES } from './letterImports';

/**
 * « Importer depuis Resend » (request of the user, 30/12/2026): the e-mails the account of Resend sent, added to the
 * history and to the exchanges of the case whose contact received them. Asked by those who import the letters of
 * MySendingBox (`importsLetters`). An e-mail that finds no case is kept nowhere.
 */

/** The oldest day an import may start from. */
export const EMAIL_IMPORT_FIRST_DAY = '2020-01-01';

/** From which day (`2026-01-01`); never a day to come. */
export const emailImportAsk = z.object({ since: z.iso.date() });

export const emailImportRun = z.object({
  state: z.enum(LETTER_IMPORT_RUN_STATES),
  /** E-mails sent from « 30/12/2025 ». */
  since: z.string(),
  /** Asked « 30/12/2026 à 11:05 ». */
  askedAt: z.string(),
  finishedAt: z.string().nullable(),
  /** E-mails read at Resend, whoever received them. */
  read: z.number().int().nonnegative(),
  /** Added to the history of a case. */
  added: z.number().int().nonnegative(),
  /** Already shown by the application. */
  known: z.number().int().nonnegative(),
  /** Their address belongs to several cases, and their subject names none: left aside. */
  several: z.number().int().nonnegative(),
  /** Why it failed: `NO_PROVIDER_KEY`, `PROVIDER_KEY_RESTRICTED`, `PROVIDER_KEY_REFUSED`, `PROVIDER_BUSY`… */
  failure: z.string().max(40).nullable(),
});
export type EmailImportRun = z.infer<typeof emailImportRun>;
/** The last import asked, by anyone who may import; none yet: null. */
export const emailImports = z.object({ run: emailImportRun.nullable() });
