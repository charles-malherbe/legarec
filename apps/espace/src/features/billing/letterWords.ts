/** The table a letter prints: « Détail des règlements reçus ». */
export interface LetterTable {
  caption: string;
  head: string[];
  rows: string[][];
}
/** What a letter prints, read from its page: the sheet of Facturation shows these words, never its own. */
export interface LetterWords {
  /** « Attestation de solde », and « Recouvrement amiable » under it. */
  kind: string;
  sub: string;
  /** The lines on the left: « Votre créancier : … », « N/Réf. : … ». */
  sender: string[];
  /** The name first, then the lines under it. */
  recipient: string[];
  /** « Paris, le 28/12/2026 ». */
  place: string;
  subject: string;
  /** The paragraphs above the figures, then those under the table. */
  opening: string[];
  closing: string[];
  /** « Montant total réglé », « Dossier soldé le », « Reste dû », each with its value as written. */
  figures: [label: string, value: string][];
  table: LetterTable | null;
  signature: string[];
}

/** One text a line, the no-break spaces of the amounts kept. */
const lines = (node: Element | null | undefined) =>
  (node?.textContent ?? '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter(Boolean);
const line = (node: Element | null | undefined) => lines(node).join(' ');

/**
 * The words of the very letter the debtor will receive (28/12/2026, as `wordsOf` for a document of Facturation): read as
 * text only, never put back as HTML.
 */
export function letterWords(html: string): LetterWords {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll('style, script').forEach((node) => node.remove());
  body.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  const table = body.querySelector('table.lines');
  const figures = body.querySelector('.figures');
  const words: LetterWords = {
    kind: line(body.querySelector('.corner .kind')),
    sub: line(body.querySelector('.corner .sub')),
    sender: lines(body.querySelector('.sender')),
    recipient: lines(body.querySelector('.window .recipient')),
    place: line(body.querySelector('.place')),
    subject: line(body.querySelector('.subject')).replace(/^Objet\s*:\s*/u, ''),
    opening: [],
    closing: [],
    figures: [...(figures?.querySelectorAll(':scope > div') ?? [])].map((item) => [line(item.querySelector('span')), line(item.querySelector('b'))]),
    table: table && {
      caption: line(table.querySelector('caption')),
      head: [...table.querySelectorAll('thead th')].map(line),
      rows: [...table.querySelectorAll('tbody tr')].map((row) => [...row.querySelectorAll('td')].map(line)),
    },
    signature: [...body.querySelectorAll('.signature p')].map(line).filter(Boolean),
  };
  // What is left is the text of the firm: above what the letter lays out in its middle, or under it.
  const middle = figures ?? table;
  for (const node of body.querySelectorAll('p')) {
    if (node.closest('.first, .subject, .signature, .mentions, .figures, table')) continue;
    const text = lines(node).join('\n');
    if (!text) continue;
    const above = middle === null || Boolean(node.compareDocumentPosition(middle) & Node.DOCUMENT_POSITION_FOLLOWING);
    words[above ? 'opening' : 'closing'].push(text);
  }
  return words;
}
