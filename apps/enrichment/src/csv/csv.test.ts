import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Enrichment } from '../enrich/enricher';
import { chooseColumns, detectColumns, leadsSomewhere, recordOf } from './columns';
import { CsvError, decodeCsv, readCsv } from './read';
import { cellOf, writeCsv } from './write';

const sample = readFileSync(new URL('../../exemples/fiches.csv', import.meta.url));
const read = (text: string) => readCsv(text, 100);

describe('reading a CSV file', () => {
  it('reads the example: Windows-1252, semicolons, accents and quotes', () => {
    const table = readCsv(decodeCsv(sample), 10);
    expect(table.delimiter).toBe(';');
    expect(table.header.slice(0, 4)).toEqual(['Référence', 'Société', 'Prénom', 'Nom']);
    expect(table.rows).toHaveLength(5);
    expect(table.rows[0]).toContain('Café des Tests Élégants');
    expect(table.rows[0]?.at(-1)).toBe('Payeur à l’heure');
    expect(table.rows[1]?.at(-1)).toBe('Adresse ; à vérifier');
  });

  it.each([
    ['UTF-8', Buffer.from('société;é')],
    ['UTF-8 with its mark', Buffer.from('\uFEFFsociété;é')],
    ['UTF-16', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('société;é', 'utf16le')])],
    ['Windows-1252', Buffer.from('société;é', 'latin1')],
  ])('%s', (_name, bytes) => expect(read(decodeCsv(bytes)).header).toEqual(['société', 'é']));

  it.each([
    ['a;b\n1;2', ';', [['1', '2']]],
    ['a,b\r\n1,"2,3"\r\n', ',', [['1', '2,3']]],
    ['a\tb\r1\t2', '\t', [['1', '2']]],
    ['"a;a",b\n1,2', ',', [['1', '2']]],
    ['sep=|\na|b\n1|2', '|', [['1', '2']]],
    ['a;b\n"dit ""oui""";"deux\nlignes"', ';', [['dit "oui"', 'deux\nlignes']]],
    ['a;b\n="0123";"=""0456"""', ';', [['0123', '0456']]],
    [
      'a;b\n1\n;\n1;2;3',
      ';',
      [
        ['1', '', ''],
        ['1', '2', '3'],
      ],
    ],
  ])('%j', (text, delimiter, rows) => expect(read(text)).toMatchObject({ delimiter, rows }));

  it('says what is wrong, and where', () => {
    expect(() => read('')).toThrow(new CsvError('empty'));
    expect(() => read('a;b\n1;"2')).toThrow(expect.objectContaining({ problem: 'quotes', line: 2 }));
    expect(() => readCsv('a\n1\n2\n3', 2)).toThrow(expect.objectContaining({ problem: 'too-many-rows' }));
    expect(() => read(';'.repeat(600))).toThrow(expect.objectContaining({ problem: 'too-many-columns' }));
  });
});

describe('recognising the columns', () => {
  it.each([
    [
      ['Société', 'Prénom', 'Nom', 'E-mail', 'Téléphone', 'Code postal', 'Ville', 'N° SIRET'],
      ['company', 'firstName', 'lastName', 'email', 'phone', 'postalCode', 'city', 'siret'],
    ],
    [
      ['Company Name', 'First Name', 'Last Name', 'Email Address', 'Phone Number', 'Zip', 'City', 'Website'],
      ['company', 'firstName', 'lastName', 'email', 'phone', 'postalCode', 'city', 'website'],
    ],
    [
      ['companyName', 'lastName', 'SIREN', 'Pays'],
      ['company', 'lastName', 'siren', 'country'],
    ],
    [
      ['Nom', 'CP'],
      ['company', 'postalCode'],
    ],
    [
      ['Nom', 'Raison sociale'],
      ['lastName', 'company'],
    ],
  ])('%j', (header, fields) => {
    const mapping = detectColumns(header);
    expect(Object.fromEntries(Object.entries(mapping).map(([field, index]) => [index, field]))).toEqual(
      Object.fromEntries(fields.map((field, index) => [index, field])),
    );
  });

  it('follows the caller, and knows when nothing leads anywhere', () => {
    expect(chooseColumns(['Client final', 'Nom'], { company: 'client FINAL' })).toEqual({ company: 0, lastName: 1 });
    expect(chooseColumns(['A'], { company: 'B' })).toBeNull();
    expect(leadsSomewhere(detectColumns(['Prénom', 'Nom', 'Ville']))).toBe(false);
  });

  it('gives back the zeros Excel dropped, in France only', () => {
    const mapping = detectColumns(['Société', 'CP', 'Tél', 'Siren', 'Pays']);
    expect(recordOf(['Exemple', '1000', '199001234', '5580121', ''], mapping)).toMatchObject({ postalCode: '01000', phone: '0199001234' });
    expect(recordOf(['Exemple', '1000', '', '', 'Belgique'], mapping)).toMatchObject({ postalCode: '1000', country: 'BE' });
    expect(recordOf(['Exemple', '', '', '', 'Atlantide'], mapping)).toMatchObject({ country: 'ZZ' });
    expect(recordOf(['x'.repeat(300), '', '', '', ''], mapping)).toBeNull();
  });
});

describe('writing a cell', () => {
  it.each(['=1+1', '+cmd|x', '-2+3+cmd', '@SUM(A1)', ' =1+1', '\t=1', '\r=1', '＝1+1', '=HYPERLINK("https://exemple.fr")', '+33 1 99 00 12 34=1'])(
    'never lets %j run as a formula',
    (value) => {
      for (const format of ['excel', 'plain'] as const) {
        const shown = read(`a\n${cellOf(value, format, ';')}`).rows[0]?.[0] ?? '';
        expect(shown.startsWith("'")).toBe(true);
        expect(shown.slice(1)).toBe(value);
      }
    },
  );
  it('shows phone numbers, SIRET and first zeros whole in Excel', () => {
    expect(cellOf('+33199001234', 'excel', ';')).toBe('"=""+33199001234"""');
    expect(cellOf('73282932000074', 'excel', ';')).toBe('"=""73282932000074"""');
    expect(cellOf('01000', 'excel', ';')).toBe('"=""01000"""');
    expect(cellOf('-12,50', 'excel', ';')).toBe('-12,50');
    // Nothing that a formula could hide in is ever written that way.
    expect(cellOf('+33"&A1', 'excel', ';')).toBe('"\'+33""&A1"');
  });
  it('leaves them as they are for a program', () => {
    for (const value of ['+33199001234', '73282932000074', '01000']) expect(cellOf(value, 'plain', ',')).toBe(value);
  });
});

describe('writing the file', () => {
  const at = '2026-12-19T10:00:00.000Z';
  const from = { source: 'website', sourceUrl: 'https://exemple.fr/contact', method: 'tel-link', checkedAt: at };
  const nowhere = { source: null, sourceUrl: null, method: null, checkedAt: null };
  const done: Enrichment = {
    complete: true,
    fields: {
      phone: { ...from, value: '+33199001234', status: 'VERIFIED', confidence: 0.92, retryable: false },
      company: {
        ...nowhere,
        value: 'Exemple',
        status: 'CONFLICT',
        confidence: null,
        retryable: false,
        found: { ...from, value: 'Autre', status: 'VERIFIED', confidence: 0.99 },
      },
    },
  };
  const refused: Enrichment = {
    complete: true,
    refusedBy: 'OPT_OUT_LIST',
    fields: { phone: { ...nowhere, value: null, status: 'OPTED_OUT', confidence: null, retryable: false } },
  };
  const table = {
    header: ['Société', 'Note'],
    rows: [
      ['Exemple', '=1+1'],
      ['Refus', 'b'],
      ['', 'c'],
    ],
    delimiter: ',',
  };

  it('for Excel: the original columns, the values, then where they come from', () => {
    const text = writeCsv(table, [done, refused, 'UNUSABLE'], 'excel');
    expect(text.startsWith('\uFEFF')).toBe(true);
    const back = readCsv(text, 10);
    expect(back.delimiter).toBe(';');
    expect(back.header.slice(0, 5)).toEqual(['Société', 'Note', 'Enrichissement', 'Entreprise (enrichi)', 'Téléphone (enrichi)']);
    const of = (line: number, column: string) => back.rows[line]?.[back.header.indexOf(column)];
    expect(of(0, 'Note')).toBe("'=1+1");
    expect(of(0, 'Téléphone (enrichi)')).toBe('+33199001234');
    expect(of(0, 'Téléphone : confiance')).toBe('0,92');
    expect(of(0, 'Téléphone : vérifié le')).toBe('19/12/2026');
    expect(of(0, 'Entreprise : statut')).toBe('conflit');
    expect(of(0, 'Entreprise : valeur trouvée')).toBe('Autre');
    expect(back.rows[1]?.slice(0, 5)).toEqual(['Refus', 'b', 'exclu par opposition', '', '']);
    expect(of(2, 'Enrichissement')).toBe('ligne inexploitable');
  });

  it('for a program: the separator of the file, codes, and no mark', () => {
    const text = writeCsv(table, [done, refused, 'PENDING'], 'plain');
    const back = readCsv(text, 10);
    expect(back.delimiter).toBe(',');
    expect(back.header).toContain('phone_status');
    expect(back.rows[0]).toContain('CONFLICT');
    expect(back.rows.map((row) => row[2])).toEqual(['DONE', 'OPTED_OUT', 'PENDING']);
  });
});
