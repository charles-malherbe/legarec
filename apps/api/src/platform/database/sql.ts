import { withInvoiceReferences } from '@legarec/contracts';
import { Prisma } from '../../generated/prisma/client';

/** Piece of a query, its values always apart from its text. */
export const sql = Prisma.sql;
export const nothing = Prisma.empty;
/** Pieces of a query one after the other, `separator` between them (« AND », « , »). */
export const joined = (pieces: Sql[], separator: string): Sql => Prisma.join(pieces, separator);
/** What was typed, at the start. */
export const startingWith = (text: string): Sql => sql`(regexp_replace(unaccent(${text.trim()}), '([\\\\%_])', '\\\\\\1', 'g') || '%')`;
export type Sql = Prisma.Sql;
/** What was typed, wherever it stands; its signs for themselves, those that `unaccent` gives back too. */
export const containing = (text: string): Sql => sql`('%' || regexp_replace(unaccent(${text.trim()}), '([\\\\%_])', '\\\\\\1', 'g') || '%')`;
/**
 * The words of a search, six at most, each to be found (19/12/2026), a single sign too (« Récent 3 »). Digits alone are one
 * number, whatever its groups (« 512 384 920 »); an invoice reference is one word, however typed (« lgr 7kq2-mz9p »).
 */
export function wordsOf(query: string): string[] {
  const text = withInvoiceReferences(query.trim());
  if (/^\d[\d\s]*$/u.test(text)) return [text.replace(/\s/gu, '')];
  return text.split(/\s+/u).filter(Boolean).slice(0, 6);
}
