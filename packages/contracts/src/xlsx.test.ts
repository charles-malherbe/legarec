import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportFileName, exportFormat, exportOf } from './exports';
import { columnName, toXlsx, XLSX_TYPE } from './xlsx';

const sheetOf = (bytes: Uint8Array) => strFromU8(unzipSync(bytes)['xl/worksheets/sheet1.xml']!);

describe('Excel file of the exports (13/12/2026)', () => {
  it('is a zip with the parts Excel reads, and the sheet named after the list', () => {
    const files = unzipSync(toXlsx([{ header: ['A'], rows: [['x']] }], 'Débiteurs'));
    expect(Object.keys(files).sort()).toEqual(
      ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/workbook.xml', 'xl/worksheets/sheet1.xml'].sort(),
    );
    expect(strFromU8(files['xl/workbook.xml']!)).toContain('<sheet name="Débiteurs"');
  });

  it('writes amounts as numbers, days as dates, and keeps identifiers as text', () => {
    const sheet = sheetOf(toXlsx([{ header: ['Montant', 'Date', 'SIRET', 'Jours'], rows: [['48200,50', '05/12/2026', '51238492000027', 12]] }], 'x'));
    expect(sheet).toContain('<c r="A2" s="3"><v>48200.5</v></c>');
    expect(sheet).toContain('<c r="B2" s="2"><v>46361</v></c>');
    expect(sheet).toContain('<c r="C2" t="inlineStr" s="0"><is><t xml:space="preserve">51238492000027</t></is></c>');
    expect(sheet).toContain('<c r="D2"><v>12</v></c>');
  });

  it('never writes a formula, and escapes what XML reserves', () => {
    const sheet = sheetOf(toXlsx([{ header: ['A'], rows: [['=HYPERLINK("x")'], ['a < b & "c"\u0007']] }], 'x'));
    expect(sheet).not.toContain('<f>');
    expect(sheet).toContain('=HYPERLINK(&quot;x&quot;)');
    expect(sheet).toContain('a &lt; b &amp; &quot;c&quot;</t>');
  });

  it('puts the blocks one under the other, titles and headers in bold', () => {
    const sheet = sheetOf(
      toXlsx(
        [
          { title: 'Un', header: ['A'], rows: [['x']] },
          { title: 'Deux', header: ['B'], rows: [] },
        ],
        'x',
      ),
    );
    expect(sheet.match(/<row r="(\d+)"/gu)).toEqual(['<row r="1"', '<row r="2"', '<row r="3"', '<row r="5"', '<row r="6"']);
    expect(sheet).toContain('<c r="A1" t="inlineStr" s="1">');
  });

  it('names the columns as Excel does', () => {
    expect([0, 25, 26, 51, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AZ', 'ZZ', 'AAA']);
  });

  it('gives Excel by default, the CSV when asked, under a neutral name', () => {
    expect(exportFormat.parse(undefined)).toBe('xlsx');
    expect(exportFormat.parse('pdf')).toBe('xlsx');
    const excel = exportOf([{ header: ['A'], rows: [] }], 'equipe', '2026-12-13', 'xlsx');
    expect(excel).toMatchObject({ type: XLSX_TYPE, name: 'equipe-2026-12-13.xlsx' });
    const csv = exportOf([{ header: ['A'], rows: [] }], 'equipe', '2026-12-13', 'csv');
    expect(csv.name).toBe(exportFileName('equipe', '2026-12-13', 'csv'));
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(csv.bytes)).toBe('﻿A\r\n');
  });
});
