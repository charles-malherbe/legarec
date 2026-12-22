import { z } from 'zod';

/**
 * Text of a message written by an employee, with its few marks: `**bold**`, `*italic*`, a line `- ` for a bullet, a
 * line `1. ` for a numbered item, lines `| a | b |` for a table whose first row names the columns, `[words](https://…)` for a
 * link (22/12/2026); a blank line between two blocks; `\*`, `\|`, `\[` and `\\` for the characters themselves. The
 * editor of the espace writes it, a draft or a template keeps it as text, and the API reads it into blocks that the
 * template of the kit escapes (DECISIONS.md, 28/11/2026): no HTML ever comes from the browser.
 */
const LINK_MAX = 2000;
/** The only addresses a message may lead to: a page of the web or an e-mail address, never `javascript:` nor a file. */
const LINK = /^(?:https?:\/\/[^\s()<>[\]"'*|\\]+|mailto:[^\s()<>[\]"'*|\\]+@[^\s()<>[\]"'*|\\]+)$/iu;
const encodeMarks = (url: string) => url.replace(/[()<>[\]"'*|\\]/gu, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);
/**
 * The address of a link as typed or pasted, made whole: `legarec.fr` gives `https://legarec.fr`, `a@b.fr` gives `mailto:a@b.fr`.
 * Null when it is not one. The characters of our marks are encoded, so that the address never closes them.
 */
export function linkOf(typed: string): string | null {
  const value = typed.trim();
  if (!value || /\s/u.test(value)) return null;
  const whole = /^[a-z][a-z\d+.-]*:(?!\d)/iu.test(value) ? value : /^[^@/]+@[^@/]+\.[^@/]+$/u.test(value) ? `mailto:${value}` : `https://${value}`;
  const url = encodeMarks(whole);
  if (url.length > LINK_MAX || !LINK.test(url)) return null;
  if (/^mailto:/iu.test(url)) return url;
  try {
    const { hostname, username, password } = new URL(url);
    // A site has a domain name; an address that carries an identifier hides where it leads.
    return /\.[^.\d][^.]*$/u.test(hostname) && !username && !password ? url : null;
  } catch {
    return null;
  }
}
export const messageRun = z.object({
  text: z.string().min(1),
  bold: z.literal(true).optional(),
  italic: z.literal(true).optional(),
  href: z.string().max(LINK_MAX).regex(LINK).optional(),
});
export type MessageRun = z.infer<typeof messageRun>;
const runs = z.array(messageRun).min(1);
/** A table is read on a phone too: a statement longer than that goes as an attachment. */
export const TABLE_COLUMNS_MAX = 6;
export const TABLE_ROWS_MAX = 50;
export const messageBlock = z.union([
  z.object({ paragraph: runs }).strict(),
  z.object({ bullets: z.array(runs).min(1) }).strict(),
  z.object({ numbers: z.array(runs).min(1) }).strict(),
  // Every row has as many cells as the first one; an empty cell has no run.
  z
    .object({
      table: z
        .array(z.array(z.array(messageRun)).min(1).max(TABLE_COLUMNS_MAX))
        .min(1)
        .max(TABLE_ROWS_MAX),
    })
    .strict(),
]);
export type MessageBlock = z.infer<typeof messageBlock>;

const BULLET = /^[-•]\s+/u;
const NUMBER = /^\d{1,3}[.)]\s+/u;

/** `[words](address)` at the start of a text; anything else in brackets is text. */
const LINKED = /^\[((?:\\.|[^\\[\]\n])+)\]\(([^\s()]+)\)/u;
/** `**` and `*` that open and close a mark; one left alone is a character. */
export function readRuns(line: string): MessageRun[] {
  const tokens: { kind: 'text' | '**' | '*'; value: string; href?: string }[] = [];
  let text = '';
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index] ?? '';
    const linked = char === '[' ? LINKED.exec(line.slice(index)) : null;
    const href = linked && linkOf(linked[2] ?? '');
    if (linked && href) {
      if (text) tokens.push({ kind: 'text', value: text });
      text = '';
      tokens.push({ kind: 'text', value: (linked[1] ?? '').replace(/\\([*|\\[\]])/gu, '$1'), href });
      index += linked[0].length - 1;
    } else if (char === '\\' && /[*|\\[]/u.test(line[index + 1] ?? '')) {
      text += line[index + 1];
      index += 1;
    } else if (char === '*') {
      if (text) tokens.push({ kind: 'text', value: text });
      text = '';
      const double = line[index + 1] === '*';
      tokens.push({ kind: double ? '**' : '*', value: double ? '**' : '*' });
      if (double) index += 1;
    } else text += char;
  }
  if (text) tokens.push({ kind: 'text', value: text });
  // A mark without its pair is written as typed.
  for (const kind of ['**', '*'] as const) {
    const marks = tokens.filter((token) => token.kind === kind);
    if (marks.length % 2 === 1) Object.assign(marks.at(-1) ?? {}, { kind: 'text' });
  }
  const result: MessageRun[] = [];
  let bold = false;
  let italic = false;
  for (const token of tokens) {
    if (token.kind === '**') bold = !bold;
    else if (token.kind === '*') italic = !italic;
    else {
      const last = result.at(-1);
      if (last && !!last.bold === bold && !!last.italic === italic && last.href === token.href) last.text += token.value;
      else
        result.push({
          text: token.value,
          ...(bold ? { bold: true as const } : {}),
          ...(italic ? { italic: true as const } : {}),
          ...(token.href ? { href: token.href } : {}),
        });
    }
  }
  return result.some((run) => run.text.trim()) ? result : [];
}

const ROW = /^\|.*(?<!\\)\|$/u;
/** The cells of a line `| a | b |`: a bar written `\|` stays in its cell. */
function readRow(line: string): MessageRun[][] {
  const cells = [''];
  for (let index = 1; index < line.length - 1; index += 1) {
    const char = line[index] ?? '';
    if (char === '\\') {
      cells[cells.length - 1] += char + (line[index + 1] ?? '');
      index += 1;
    } else if (char === '|') cells.push('');
    else cells[cells.length - 1] += char;
  }
  return cells.map((cell) => readRuns(cell.trim()));
}

/** The blocks of a paragraph of text: a list when each of its lines is an item of the same kind. */
export function readBlock(paragraph: string): MessageBlock | null {
  const lines = paragraph
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return null;
  const items = (pattern: RegExp) => lines.map((line) => readRuns(line.replace(pattern, ''))).filter((item) => item.length > 0);
  if (lines.every((line) => BULLET.test(line))) return { bullets: items(BULLET) };
  if (lines.every((line) => NUMBER.test(line))) return { numbers: items(NUMBER) };
  if (lines.every((line) => ROW.test(line))) {
    const rows = lines.slice(0, TABLE_ROWS_MAX).map(readRow);
    const width = Math.min(TABLE_COLUMNS_MAX, Math.max(...rows.map((row) => row.length)));
    if (rows.some((row) => row.some((cell) => cell.length > 0)))
      return { table: rows.map((row) => Array.from({ length: width }, (_, index) => row[index] ?? [])) };
    return null;
  }
  const read = readRuns(lines.join('\n'));
  return read.length > 0 ? { paragraph: read } : null;
}

/** The whole text, cut at blank lines. */
export const readMessage = (text: string): MessageBlock[] =>
  text
    .replace(/\r\n?/gu, '\n')
    .split(/\n[^\S\n]*\n/u)
    .flatMap((paragraph) => readBlock(paragraph) ?? []);

/** What the marks leave to read: the preview of an e-mail, a search. */
export const plainOf = (block: MessageBlock): string =>
  'paragraph' in block
    ? block.paragraph.map((run) => run.text).join('')
    : 'table' in block
      ? block.table.map((row) => row.map((cell) => cell.map((run) => run.text).join('')).join(' ')).join(' · ')
      : ('bullets' in block ? block.bullets : block.numbers).map((item) => item.map((run) => run.text).join('')).join(' · ');

/** A bracket is escaped only where it would read as a link: « [pièce jointe] » stays as typed. */
const escapeMarks = (text: string) => text.replace(/[\\*|]|\[(?=[^[\]\n]*\]\()/gu, (char) => `\\${char}`);
const escapeLinked = (text: string) => text.replace(/\s*\n\s*/gu, ' ').replace(/[\\*|[\]]/gu, (char) => `\\${char}`);
/** Runs written back with their marks: what the editor saves. */
export function writeRuns(list: MessageRun[]): string {
  return list
    .map((run) => {
      const text = run.href ? escapeLinked(run.text) : escapeMarks(run.text);
      // The marks hold the words, not the spaces around them: « **Bonjour** » rather than « ** Bonjour** ».
      const [, before = '', core = '', after = ''] = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text) ?? [];
      if (!core) return text;
      const mark = (run.bold ? '**' : '') + (run.italic ? '*' : '');
      const close = (run.italic ? '*' : '') + (run.bold ? '**' : '');
      return `${before}${mark}${run.href ? `[${core}](${run.href})` : core}${close}${after}`;
    })
    .join('');
}
export const writeMessage = (blocks: MessageBlock[]): string =>
  blocks
    .map((block) =>
      'paragraph' in block
        ? writeRuns(block.paragraph)
        : 'bullets' in block
          ? block.bullets.map((item) => `- ${writeRuns(item)}`).join('\n')
          : 'table' in block
            ? block.table.map((row) => `| ${row.map((cell) => writeRuns(cell).replace(/\s*\n\s*/gu, ' ')).join(' | ')} |`).join('\n')
            : block.numbers.map((item, index) => `${index + 1}. ${writeRuns(item)}`).join('\n'),
    )
    .filter(Boolean)
    .join('\n\n');
