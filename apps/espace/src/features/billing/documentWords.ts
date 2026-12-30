/** A paragraph or a title of the document; `boxed`: in a frame, as the payment of an invoice. */
export interface Block {
  title: boolean;
  boxed: boolean;
  text: string;
}
/** What a document prints besides what is typed, read from its page. */
export interface DocumentWords {
  subtitle: string;
  /** The name first, then the lines under it. */
  issuer: string[];
  client: string[];
  /** Above the lines, then under the totals; a contract has no line: all of it is `after`. */
  before: Block[];
  after: Block[];
  signatures: string[][];
}

/** One text a line, the no-break spaces of the amounts kept. */
const lines = (node: Element | null | undefined) =>
  (node?.textContent ?? '')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/gu, ' ').trim())
    .filter(Boolean);
const take = (node: Element | null | undefined) => {
  const text = lines(node);
  node?.remove();
  return text;
};
function party(node: Element | undefined): string[] {
  take(node?.querySelector('h3'));
  // One line each: those of the models of 29/12/2026 are blocks, without a line break between them.
  node?.querySelectorAll('div').forEach((line) => line.append('\n'));
  return [...take(node?.querySelector('.name')), ...lines(node)];
}

/**
 * The words of the very page the client will receive (« Pourquoi l’aperçu […] différent du modèle ? », 27/12/2026): the sheet
 * prints them around its fields rather than saying them again its own way. Read as text only, never put back as HTML.
 */
export function wordsOf(html: string): DocumentWords {
  const { body } = new DOMParser().parseFromString(html, 'text/html');
  body.querySelectorAll('style, script').forEach((node) => node.remove());
  body.querySelectorAll('br').forEach((node) => node.replaceWith('\n'));
  const subtitle = take(body.querySelector('.doc-head .kind small')).join(' ');
  const [issuer, client] = [...body.querySelectorAll('.parties .party')];
  const words: DocumentWords = {
    subtitle,
    issuer: party(issuer),
    client: party(client),
    before: [],
    after: [],
    signatures: [...body.querySelectorAll('.sign .slot')].map((slot) => [...slot.querySelectorAll('p')].flatMap(lines)),
  };
  body.querySelectorAll('.doc-head, .meta, .parties, .between, .sign, .totals').forEach((node) => node.remove());
  const table = body.querySelector('table.lines');
  let article = 0;
  for (const node of body.querySelectorAll('h2, h3, p, li')) {
    if (node.parentElement?.closest('p, li')) continue;
    const text = lines(node).join('\n');
    if (!text) continue;
    const title = /^H\d$/u.test(node.tagName);
    // The number of an article is drawn by the styles of the page.
    const numbered = title && node.closest('.articles') ? `Article ${++article} – ${text}` : text;
    const above = table !== null && Boolean(node.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING);
    words[above ? 'before' : 'after'].push({ title, boxed: node.closest('.box') !== null, text: numbered });
  }
  return words;
}
