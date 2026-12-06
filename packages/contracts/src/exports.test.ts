import { describe, expect, it } from 'vitest';
import { csvAmount, csvDay, exportFileName, toCsv } from './exports';

describe('CSV of the exports', () => {
  it('starts with a BOM, splits by ; and ends lines with CRLF', () => {
    expect(toCsv([{ header: ['A', 'B'], rows: [['x', 1]] }])).toBe('﻿A;B\r\nx;1\r\n');
  });
  it('quotes a cell holding ; " or a line break', () => {
    expect(toCsv([{ header: ['A'], rows: [['Dupont; fils'], ['dit "le grand"'], ['deux\nlignes']] }])).toBe(
      '﻿A\r\n"Dupont; fils"\r\n"dit ""le grand"""\r\n"deux\nlignes"\r\n',
    );
  });
  it('never lets a cell become a formula, but keeps negative amounts', () => {
    expect(toCsv([{ header: ['A'], rows: [['=1+1'], ['+33'], ['@x'], ['-x'], ['-12,50']] }])).toBe("﻿A\r\n'=1+1\r\n'+33\r\n'@x\r\n'-x\r\n-12,50\r\n");
  });
  it('writes amounts, dates and decimals the French way', () => {
    expect(csvAmount(4_820_050)).toBe('48200,50');
    expect(csvAmount(-1_250)).toBe('-12,50');
    expect(csvDay('2026-12-05')).toBe('05/12/2026');
    expect(toCsv([{ header: ['A'], rows: [[12.5], [null]] }])).toBe('﻿A\r\n12,5\r\n\r\n');
  });
  it('separates blocks by an empty line, each under its title', () => {
    expect(
      toCsv([
        { title: 'Un', header: ['A'], rows: [] },
        { title: 'Deux', header: ['B'], rows: [] },
      ]),
    ).toBe('﻿Un\r\nA\r\n\r\nDeux\r\nB\r\n');
  });
  it('names a file by its list and its day only', () => {
    expect(exportFileName('debiteurs', '2026-12-04')).toBe('debiteurs-2026-12-04.csv');
  });
});
