import { strToU8, zipSync } from 'fflate';

/**
 * An Excel workbook (.xlsx) from the same blocks as the CSV of a list (13/12/2026): one sheet, the blocks one under the
 * other as in the CSV, titles and headers in bold. Amounts become numbers (`48200,50` → 48 200,00) and days become dates
 * (`05/12/2026`), so that Excel computes and sorts with them; every other text stays text, written as such: never a formula.
 */
export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

type Cell = string | number | null;
export interface SheetBlock {
  title?: string;
  header: string[];
  rows: Cell[][];
}

// Styles of `styles.xml`: 0 plain, 1 bold, 2 date, 3 amount with two decimals.
const PLAIN = 0;
const BOLD = 1;
const DATE = 2;
const AMOUNT = 3;

const AMOUNT_TEXT = /^-?\d{1,15},\d+$/u;
const DAY_TEXT = /^(\d{2})\/(\d{2})\/(\d{4})$/u;

// Characters XML 1.0 does not allow: removed, never written.
// eslint-disable-next-line no-control-regex
const FORBIDDEN = /[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/gu;
const escape = (text: string): string =>
  text.replace(FORBIDDEN, '').replace(/&/gu, '&amp;').replace(/</gu, '&lt;').replace(/>/gu, '&gt;').replace(/"/gu, '&quot;');

/** `A`, `B`… `Z`, `AA`: the letters of a column, from 0. */
export function columnName(index: number): string {
  let name = '';
  for (let rest = index + 1; rest > 0; rest = Math.floor((rest - 1) / 26)) name = String.fromCharCode(65 + ((rest - 1) % 26)) + name;
  return name;
}

/** Days since 30/12/1899, as Excel counts them. */
function serial(day: number, month: number, year: number): number | null {
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return time / 86_400_000 + 25_569;
}

function cellXml(ref: string, value: Cell, bold: boolean): string {
  if (value === null || value === '') return '';
  if (typeof value === 'number') return Number.isFinite(value) ? `<c r="${ref}"${bold ? ` s="${BOLD}"` : ''}><v>${value}</v></c>` : '';
  if (!bold) {
    if (AMOUNT_TEXT.test(value)) return `<c r="${ref}" s="${AMOUNT}"><v>${Number(value.replace(',', '.'))}</v></c>`;
    const day = DAY_TEXT.exec(value);
    const days = day ? serial(Number(day[1]), Number(day[2]), Number(day[3])) : null;
    if (days !== null) return `<c r="${ref}" s="${DATE}"><v>${days}</v></c>`;
  }
  return `<c r="${ref}" t="inlineStr"${bold ? ` s="${BOLD}"` : ` s="${PLAIN}"`}><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
}

function sheetXml(blocks: SheetBlock[]): string {
  const rows: string[] = [];
  const widths: number[] = [];
  let line = 0;
  const add = (cells: Cell[], bold: boolean) => {
    line += 1;
    cells.forEach((value, index) => {
      const length = value === null ? 0 : String(value).length;
      widths[index] = Math.max(widths[index] ?? 8, Math.min(length + 2, 60));
    });
    const xml = cells.map((value, index) => cellXml(`${columnName(index)}${line}`, value, bold)).join('');
    rows.push(`<row r="${line}">${xml}</row>`);
  };
  for (const [index, block] of blocks.entries()) {
    if (index > 0) line += 1;
    if (block.title) {
      line += 1;
      rows.push(`<row r="${line}">${cellXml(`A${line}`, block.title, true)}</row>`);
    }
    add(block.header, true);
    for (const row of block.rows) add(row, false);
  }
  const cols = widths.length
    ? `<cols>${widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${cols}<sheetData>${rows.join('')}</sheetData></worksheet>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="dd/mm/yyyy"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs></styleSheet>`;

const sheetName = (sheet: string) => escape(sheet.replace(/[[\]:*?/\\]/gu, ' ').slice(0, 31) || 'Export');

/** The workbook, zipped: a sheet named after the list (31 characters at most, none of `[]:*?/\`). */
export function toXlsx(blocks: SheetBlock[], sheet: string): Uint8Array {
  return toXlsxBook([{ name: sheet, blocks }]);
}

/**
 * A workbook of several sheets (templates of Rapports, 17/12/2026), each with its blocks; two sheets never share a name
 * (Excel refuses it): the second one gets « (2) ».
 */
export function toXlsxBook(sheets: { name: string; blocks: SheetBlock[] }[]): Uint8Array {
  const names: string[] = [];
  for (const sheet of sheets) {
    let name = sheetName(sheet.name);
    for (let count = 2; names.some((taken) => taken.toLowerCase() === name.toLowerCase()); count += 1)
      name = `${sheetName(sheet.name).slice(0, 27)} (${count})`;
    names.push(name);
  }
  const numbers = sheets.map((_, index) => index + 1);
  const files: Record<string, string> = {
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${numbers.map((number) => `<Override PartName="/xl/worksheets/sheet${number}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    'xl/workbook.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${numbers.map((number, index) => `<sheet name="${names[index]}" sheetId="${number}" r:id="rId${number}"/>`).join('')}</sheets></workbook>`,
    'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${numbers.map((number) => `<Relationship Id="rId${number}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${number}.xml"/>`).join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    'xl/styles.xml': STYLES,
    ...Object.fromEntries(sheets.map((sheet, index) => [`xl/worksheets/sheet${index + 1}.xml`, sheetXml(sheet.blocks)])),
  };
  // A fixed date in the zip: the same blocks always give the same bytes.
  const mtime = new Date(Date.UTC(2026, 0, 1));
  return zipSync(Object.fromEntries(Object.entries(files).map(([path, text]) => [path, [strToU8(text), { mtime }]])));
}
