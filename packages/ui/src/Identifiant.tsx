import type { ReactNode } from 'react';
import css from './Identifiant.module.css';

/**
 * A SIREN, a SIRET or a VAT number shown as text, never as a call link (13/12/2026); so is the number of an invoice, a
 * credit note, a quote or a contract, and the creditor's own reference of an invoice (14/12/2026). The click-to-call
 * extension of the firm's browsers (3CX Click2Call) reads each text node of the page on its own and turns 7 to 15 digits
 * into a link that dials them, but never reads inside `<code>` (nor `<a>`, `<pre>`, `<input>`…). The number is therefore
 * a `<code>` drawn as the text around it (`font: inherit`, family of the text token) and without the role of computer
 * code (`role="none"`): the same on screen, in a copy and for a screen reader.
 */
export function Identifiant({ value, children }: { value: string; children?: ReactNode }) {
  if (!value) return null;
  return (
    <code role="none" className={css.root}>
      {children ?? value}
    </code>
  );
}

/**
 * A SIREN (`512 384 920`), a SIRET (`512 384 920 00027`) or a French VAT number (`FR 76 512 384 920`, `FR76512384920`),
 * its groups apart or together, never the end of a longer number: a phone number (`+33 612 487 703`, `0 800 123 456`), an
 * amount (`1 248 200 000.00 €`) or an IBAN does not match, and stays within reach of the extension.
 */
const IDENTIFIERS = /(?<![\p{L}\p{N}])(?<!\d[ \u00a0\u202f])(?:FR ?[\dA-Z]{2} ?)?\d{3}([ \u00a0\u202f]?)\d{3}\1\d{3}(?:\1\d{5})?(?![\p{L}\p{N}])/gu;

/**
 * The number of an invoice, a credit note, a quote or a contract written in a text (14/12/2026): capital letters then
 * digits, or a year then digits, joined by hyphens (`F-2026-0712`, `AV-2026-0001`, `FA-2026-0012`, `MA-1077`,
 * `2026-1184`). A phone number (`01-87-88-02-98`), a date (`2026-12-14`), an amount, an IBAN or digits alone
 * (`Chèque 0004512`) do not match; nor does a case reference (`LGR-2026-00142`), which the extension never links (letters
 * before its digits) and which the screens and their tests read as one text.
 */
export const INVOICE_REFERENCES = /(?<![\p{L}\p{N}-])(?:(?!LGR-)\p{Lu}{1,5}-\d+(?:-\d+)*|\d{4}-\d{3,}(?:-\d+)*)(?![\p{L}\p{N}]|-\d)/u;

/**
 * The digits alone that a text names itself (24/12/2026): « Facture 4821097 », « factures n° 4821097, 4821098 et 4821099 »,
 * « Chèque 0004512 ». Never an amount (`12500.00`, `12 500 €`), nor a phone number, written in pairs.
 */
const NAMED_DIGITS =
  /(?<=(?<!\p{L})(?:[Ff]actures?|[Aa]voirs?|[Dd]evis|[Cc]ontrats?|[Cc]hèques?)(?: impayés?)?\s(?:[Nn]°\s?)?(?:\d{5,15}(?:, | et ))*)\d{5,15}(?![\p{L}\p{N}]|[.,]\d|\s?[€%])/u;

/** The SIREN, SIRET and VAT numbers first, then the invoice references: what `TexteIdentifiants` keeps apart. */
const IDENTIFIERS_AND_REFERENCES = new RegExp(`${IDENTIFIERS.source}|${INVOICE_REFERENCES.source}|${NAMED_DIGITS.source}`, 'gu');
/** A letter or a digit: a known number is found only as a whole word. */
const WORD_EDGE = /^[\p{L}\p{N}]$/u;

/**
 * Where the SIREN, SIRET and VAT numbers and the invoice references of a text start and end: for a text that also marks
 * words (the search). `values`: numbers known to be in the text whatever their shape (an invoice number of digits alone,
 * the creditor's own reference), each found as a whole word; where two overlap, the first and longest is kept.
 */
export function identifierRanges(text: string, values: readonly string[] = []): [number, number][] {
  const found: [number, number][] = [...text.matchAll(IDENTIFIERS_AND_REFERENCES)].map((match) => [match.index, match.index + match[0].length]);
  for (const value of new Set(values.filter((item) => item.trim()))) {
    for (let at = text.indexOf(value); at !== -1; at = text.indexOf(value, at + 1)) {
      const end = at + value.length;
      if (!WORD_EDGE.test(text.slice(Math.max(0, at - 1), at)) && !WORD_EDGE.test(text.slice(end, end + 1))) found.push([at, end]);
    }
  }
  if (values.length === 0) return found;
  found.sort((one, other) => one[0] - other[0] || other[1] - one[1]);
  const kept: [number, number][] = [];
  for (const range of found) if (range[0] >= (kept.at(-1)?.[1] ?? 0)) kept.push(range);
  return kept;
}

/**
 * A text made elsewhere (by the API, in a sentence, in the details of a confirmation) whose SIREN, SIRET and VAT numbers
 * and invoice references, and the `values` it is known to hold (see `identifierRanges`), are each shown by
 * `Identifiant`. A text without any is given back as it is.
 */
export function TexteIdentifiants({ text, values }: { text: string; values?: readonly string[] }): ReactNode {
  const pieces: ReactNode[] = [];
  let last = 0;
  for (const [start, end] of identifierRanges(text, values)) {
    if (start > last) pieces.push(text.slice(last, start));
    pieces.push(<Identifiant key={start} value={text.slice(start, end)} />);
    last = end;
  }
  if (pieces.length === 0) return text;
  if (last < text.length) pieces.push(text.slice(last));
  return pieces;
}
