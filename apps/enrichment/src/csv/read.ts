export interface Table {
  header: string[];
  rows: string[][];
  delimiter: string;
}
export type CsvProblem = 'empty' | 'quotes' | 'too-many-rows' | 'too-many-columns';
/** The file cannot be read as a table. The line counts from 1, header included. */
export class CsvError extends Error {
  override readonly name = 'CsvError';
  constructor(
    readonly problem: CsvProblem,
    readonly line: number | null = null,
  ) {
    super(`CSV: ${problem}`);
  }
}

/** UTF-8 with or without its mark, UTF-16 when it has one, else Windows-1252: what Excel writes in France by « CSV ». */
export function decodeCsv(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

const DELIMITERS = [';', ',', '\t', '|'];
const COLUMNS_MAX = 500;

/** The separator of the first line, outside of its quotes; the semicolon, French, when nothing tells. */
function delimiterOf(text: string): string {
  const counts = new Map(DELIMITERS.map((item) => [item, 0]));
  let quoted = false;
  for (const letter of text) {
    if (letter === '"') quoted = !quoted;
    else if (!quoted && (letter === '\n' || letter === '\r')) break;
    else if (!quoted && counts.has(letter)) counts.set(letter, counts.get(letter)! + 1);
  }
  return [...counts].toSorted((a, b) => b[1] - a[1])[0]![0];
}

/** RFC 4180, with the habits of Excel: any end of line, an optional `sep=;` line, `="0123"` read as the text it protects. */
export function readCsv(input: string, maxRows: number): Table {
  let text = input.replace(/^\uFEFF/u, '');
  const declared = /^sep=(.)\r?\n/iu.exec(text);
  if (declared) text = text.slice(declared[0].length);
  const delimiter = declared?.[1] ?? delimiterOf(text);
  const lines: string[][] = [];
  let cells: string[] = [];
  let line = 1;
  let at = 0;
  const endLine = () => {
    if (cells.some((cell) => cell.trim() !== '')) lines.push(cells);
    cells = [];
    if (lines.length > maxRows + 1) throw new CsvError('too-many-rows');
  };
  while (at <= text.length) {
    let cell = '';
    const protectedText = text.startsWith('="', at);
    if (text[at] === '"' || protectedText) {
      const start = line;
      at += protectedText ? 2 : 1;
      for (;;) {
        const end = text.indexOf('"', at);
        if (end === -1) throw new CsvError('quotes', start);
        cell += text.slice(at, end);
        at = end + 1;
        if (text[at] !== '"') break;
        cell += '"';
        at += 1;
      }
      line += cell.split('\n').length - 1;
    }
    // Plain text, or what follows a closing quote by mistake.
    let end = at;
    while (end < text.length && text[end] !== delimiter && text[end] !== '\n' && text[end] !== '\r') end += 1;
    cell += text.slice(at, end);
    at = end;
    cells.push(/^="([^"]*)"$/u.exec(cell)?.[1] ?? cell);
    if (cells.length > COLUMNS_MAX) throw new CsvError('too-many-columns', line);
    if (text[at] === delimiter) {
      at += 1;
      continue;
    }
    endLine();
    if (at >= text.length) break;
    at += text[at] === '\r' && text[at + 1] === '\n' ? 2 : 1;
    line += 1;
  }
  const [header, ...rows] = lines;
  if (!header) throw new CsvError('empty');
  let width = header.length;
  for (const row of rows) width = Math.max(width, row.length);
  const full = (row: string[]) => [...row, ...Array<string>(width - row.length).fill('')];
  return { header: full(header), rows: rows.map(full), delimiter };
}
