import { z } from 'zod';
import { csvRows } from './csv';
import { ID_MAX } from './limits';

/**
 * The comments of the former follow-up, written as notes the creditor reads (30/12/2026): one line a note, with the number
 * of the invoice, which says the case, and the day it was written. Shown first, done once confirmed.
 */
export const NOTE_LINES_MAX = 500;
export const NOTE_IMPORT_TEXT_MAX = 1000;
const cell = (max: number) => z.string().trim().max(max);
export const noteLine = z.object({
  /** The line of the file, as a spreadsheet numbers it. */
  line: z.number().int().min(1).max(1_000_000),
  invoice: cell(100).min(1),
  /** AAAA-MM-JJ; anything else is a line to check. */
  on: cell(30),
  text: cell(NOTE_IMPORT_TEXT_MAX),
});
export type NoteLine = z.infer<typeof noteLine>;
const lines = z.array(noteLine).min(1).max(NOTE_LINES_MAX);
export const notePreviewBody = z.object({ lines });
/** `expected`: the notes of the summary confirmed; another number since, nothing is done (409). */
export const noteImportBody = z.object({ lines, expected: z.number().int().min(1).max(NOTE_LINES_MAX) });

export const NOTE_PROBLEMS = {
  INVOICE_UNKNOWN: 'aucun dossier n’a cette facture',
  INVOICE_SHARED: 'plusieurs dossiers ont une facture de ce numéro',
  CASE_FORGOTTEN: 'ce dossier est anonymisé',
  DAY_INVALID: 'la date manque, n’existe pas ou est à venir',
  TEXT_MISSING: 'la note est vide',
} as const;
export type NoteProblem = keyof typeof NOTE_PROBLEMS;
export const notePlan = z.object({
  notes: z.array(
    z.object({
      line: z.number().int(),
      caseId: z.string().min(1).max(ID_MAX),
      debtor: z.string(),
      creditor: z.string(),
      invoice: z.string(),
      on: z.string(),
      text: z.string(),
    }),
  ),
  /** Those already in the history of their case, by the same day and the same words: a file given twice adds nothing. */
  already: z.number().int(),
  problems: z.array(z.object({ line: z.number().int(), invoice: z.string(), reason: z.enum(Object.keys(NOTE_PROBLEMS) as [NoteProblem, ...NoteProblem[]]) })),
});
export type NotePlan = z.infer<typeof notePlan>;
export const notesImported = z.object({ imported: z.number().int() });

const headerKey = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
/** The number of an invoice, without the spaces nor the capitals that change from one file to another. */
export const invoiceKey = (number: string): string => number.replace(/\s/gu, '').toUpperCase();
/** « 30/12/2026 » or « 2026-12-30 » as `2026-12-30`; what is neither stays as written. */
export function dayOfFile(text: string): string {
  const french = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(text.trim());
  return french ? `${french[3]}-${french[2]!.padStart(2, '0')}-${french[1]!.padStart(2, '0')}` : text.trim();
}
/** Whether `AAAA-MM-JJ` is a day of the calendar. */
export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/u.test(text)) return false;
  const day = new Date(`${text}T12:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text;
}

/** The columns by the names they may have. « État », when the file has it, keeps only the notes « Proposé » after a review. */
const COLUMNS = {
  invoice: ['numero de facture', 'numero facture', 'n de facture', 'facture'],
  on: ['date de la note', 'date'],
  text: ['note visible du creancier', 'note'],
  state: ['etat'],
};
export function readNotes(text: string): { lines: NoteLine[]; left: number; error: string | null } {
  const none = { lines: [], left: 0 };
  const [header = [], ...rows] = csvRows(text, NOTE_LINES_MAX);
  const names = header.map(headerKey);
  const at = (column: keyof typeof COLUMNS) => names.findIndex((name) => COLUMNS[column].includes(name));
  const [invoice, on, note, state] = [at('invoice'), at('on'), at('text'), at('state')];
  if (invoice < 0 || on < 0 || note < 0)
    return { ...none, error: 'Le fichier doit avoir les colonnes « Numéro de facture », « Date de la note » et « Note visible du créancier ».' };
  if (rows.length > NOTE_LINES_MAX) return { ...none, error: `Plus de ${NOTE_LINES_MAX} lignes : découpez le fichier.` };
  let left = 0;
  const read = rows.flatMap((row, index) => {
    const value = (column: number) => (row[column] ?? '').trim();
    const line = { line: index + 2, invoice: value(invoice), on: dayOfFile(value(on)), text: value(note) };
    if (!line.invoice) return [];
    if (state >= 0 && headerKey(value(state)) !== 'propose') {
      left += 1;
      return [];
    }
    return [line];
  });
  if (read.length === 0) return { ...none, error: 'Le fichier ne contient aucune note à importer.' };
  if (read.some((line) => !noteLine.safeParse(line).success)) return { ...none, error: 'Une case du fichier est trop longue : vérifiez ses colonnes.' };
  return { lines: read, left, error: null };
}
