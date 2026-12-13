import type { ReactNode } from 'react';
import css from './Identifiant.module.css';

/**
 * A SIREN, a SIRET or a VAT number shown as text, never as a call link (13/12/2026). The click-to-call extension of the
 * firm's browsers (3CX Click2Call) reads each text node of the page on its own and turns 7 to 15 digits into a link that
 * dials them, but never reads inside `<code>` (nor `<a>`, `<pre>`, `<input>`…). The number is therefore a `<code>` drawn
 * as the text around it (`font: inherit`, family of the text token) and without the role of computer code
 * (`role="none"`): the same on screen, in a copy and for a screen reader.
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

/** Where the SIREN, SIRET and VAT numbers of a text start and end: for a text that also marks words (the search). */
export function identifierRanges(text: string): [number, number][] {
  return [...text.matchAll(IDENTIFIERS)].map((match) => [match.index, match.index + match[0].length]);
}

/**
 * A text made elsewhere (by the API, in a sentence, in the details of a confirmation) whose SIREN, SIRET and VAT numbers
 * are each shown by `Identifiant`. A text without any is given back as it is.
 */
export function TexteIdentifiants({ text }: { text: string }): ReactNode {
  const pieces: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(IDENTIFIERS)) {
    if (match.index > last) pieces.push(text.slice(last, match.index));
    pieces.push(<Identifiant key={match.index} value={match[0]} />);
    last = match.index + match[0].length;
  }
  if (pieces.length === 0) return text;
  if (last < text.length) pieces.push(text.slice(last));
  return pieces;
}
