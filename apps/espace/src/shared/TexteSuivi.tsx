import { Identifiant } from '@legarec/ui';
import type { ReactNode } from 'react';

/**
 * A number La Poste tracks a letter by (`1A01234567890`): 11 to 15 capitals and digits, as `sendings.tracking_number`, with
 * a run of 7 digits or more, the one the click-to-call extension of the firm's browsers (3CX Click2Call) would turn into an
 * underlined call link. Never the end of a longer word.
 */
const TRACKING = /(?<![\p{L}\p{N}])(?=[0-9A-Z]*\d{7})[0-9A-Z]{11,15}(?![\p{L}\p{N}])/gu;

/**
 * A text that may name the number La Poste tracks a letter by (« N° 1A01234567890 · Distribué le 21/11/2026 »), shown as
 * plain text: each number by `Identifiant`, so that it is read and copied, never dialled (request of the user, 14/12/2026:
 * « Pas de lien souligné pour numéro de suivi »). A text without any is given back as it is.
 */
export function TexteSuivi({ text }: { text: string }): ReactNode {
  const pieces: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TRACKING)) {
    if (match.index > last) pieces.push(text.slice(last, match.index));
    pieces.push(<Identifiant key={match.index} value={match[0]} />);
    last = match.index + match[0].length;
  }
  if (pieces.length === 0) return text;
  if (last < text.length) pieces.push(text.slice(last));
  return pieces;
}
