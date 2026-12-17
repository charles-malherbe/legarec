import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { compareKpis, REPORT_UNAVAILABLE, reportTemplateBody, reportTemplateProposal, templateExportOf, templateSheets } from './reportTemplates';
import { toXlsxBook } from './xlsx';

const DATA = {
  scope: 'TEAM' as const,
  periods: {
    month: {
      text: 'Décembre 2026 (au 17/12)',
      kpis: [{ label: 'Recouvré', value: '1 250 €', delta: '2 paiements', tone: 'neutral' as const, cents: 125_000 }],
      bars: [{ label: '1–7', entrusted: 200_000, recovered: 50_000 }],
    },
    quarter: { text: '4e trimestre 2026 (au 17/12)', kpis: [], bars: [] },
    year: { text: 'Année 2026 (au 17/12)', kpis: [], bars: [] },
  },
  outcomes: [{ label: 'Recouvré intégralement', percent: 60, tone: 'success' as const }],
  promisesKept: null,
  team: [],
  unassigned: { month: 0, quarter: 0, year: 0 },
  scheduled: [],
};

/** Templates of the reports (17/12/2026): the closed catalogue, and the sheets it gives. */
describe('templates of the reports', () => {
  it('keep the blocks of the catalogue only, each once; the answer of the assistant nothing more', () => {
    const template = { name: 'Mensuel', period: 'month', sections: ['KEY_FIGURES'], sheets: [{ sheet: 'AMOUNTS', columns: ['RATE', 'PERIOD'] }] };
    expect(reportTemplateBody.safeParse(template).success).toBe(true);
    expect(reportTemplateBody.safeParse({ ...template, sheets: [{ sheet: 'AMOUNTS', columns: ['NAME'] }] }).success).toBe(false);
    expect(reportTemplateProposal.safeParse({ ...template, unavailable: ['CASE_LIST'] }).success).toBe(true);
    // Question 471: the aged balance, the plans and the comparison are blocks, the list of the cases is not.
    expect(REPORT_UNAVAILABLE).toEqual(['CASE_LIST']);
    expect(reportTemplateProposal.safeParse({ ...template, unavailable: ['AGED_BALANCE'] }).success).toBe(false);
    expect(
      reportTemplateBody.safeParse({
        ...template,
        sections: ['AGED_BALANCE', 'PAYMENT_PLANS', 'COMPARISON'],
        sheets: [
          { sheet: 'AGED_BALANCE', columns: ['BRACKET', 'AMOUNT'] },
          { sheet: 'PAYMENT_PLANS', columns: ['DEBTOR', 'LATE'] },
          { sheet: 'COMPARISON', columns: ['LABEL', 'CHANGE'] },
        ],
      }).success,
    ).toBe(true);
    expect(reportTemplateBody.safeParse({ ...template, sheets: [{ sheet: 'PAYMENT_PLANS', columns: ['NAME'] }] }).success).toBe(false);
    expect(reportTemplateProposal.safeParse({ ...template, unavailable: [], note: 'x' }).success).toBe(false);
    expect(reportTemplateProposal.safeParse({ ...template, unavailable: ['FEES'] }).success).toBe(false);
  });

  it('give one sheet per block, its columns in the order of the template', () => {
    const [amounts] = templateSheets(DATA, 'month', { sheets: [{ sheet: 'AMOUNTS', columns: ['RATE', 'PERIOD', 'RECOVERED'] }] });
    expect(amounts).toEqual({
      name: 'Confié et recouvré',
      blocks: [{ title: 'Confié et recouvré · Décembre 2026 (au 17/12)', header: ['Taux (%)', 'Période', 'Recouvré (€)'], rows: [[25, '1–7', '500,00']] }],
    });
    const csv = new TextDecoder().decode(templateExportOf(DATA, 'month', { sheets: [{ sheet: 'OUTCOMES', columns: ['SHARE'] }] }, '2026-12-17', 'csv').bytes);
    expect(csv).toContain('Part (%)\r\n60\r\n');
  });

  it('give the aged balance, the plans and the comparison the API reads (question 471)', () => {
    const previous = {
      ...DATA.periods.month,
      text: 'Novembre 2026 (au 17/11)',
      kpis: [{ label: 'Recouvré', value: '1 000 €', delta: '', tone: 'neutral' as const, cents: 100_000 }],
    };
    const current = {
      ...DATA.periods.month,
      kpis: [...DATA.periods.month.kpis, { label: 'Taux de recouvrement', value: '52 %', delta: '', tone: 'neutral' as const }],
    };
    const comparison = compareKpis(current, previous, previous.text);
    // The rate is of all that was entrusted: it has no value « at the previous period ».
    expect(comparison!.rows).toEqual([{ label: 'Recouvré', kind: 'money', current: 125_000, previous: 100_000 }]);
    const sheets = templateSheets(
      DATA,
      'month',
      {
        sheets: [
          { sheet: 'AGED_BALANCE', columns: ['BRACKET', 'AMOUNT', 'SHARE'] },
          { sheet: 'PAYMENT_PLANS', columns: ['DEBTOR', 'REFERENCE', 'TOTAL', 'PAID', 'REMAINING', 'NEXT_DUE', 'LATE'] },
          { sheet: 'COMPARISON', columns: ['LABEL', 'CURRENT', 'PREVIOUS', 'DIFFERENCE', 'CHANGE'] },
        ],
      },
      {
        aging: [{ label: '0 – 30 j', amount: 150_000, percent: 100 }],
        plans: [{ debtor: 'SCI Les Tilleuls', reference: 'LGR-2026-1', total: 90_000, paid: 1, remaining: 2, nextDue: '2027-01-05', late: true }],
        comparison,
      },
    );
    expect(sheets.map((sheet) => sheet.blocks[0]!.title)).toEqual([
      'Balance âgée · à ce jour',
      'Dossiers en échéancier · à ce jour',
      'Comparaison · Décembre 2026 (au 17/12) face à Novembre 2026 (au 17/11)',
    ]);
    expect(sheets.map((sheet) => sheet.blocks[0]!.rows)).toEqual([
      [['0 – 30 j', '1500,00', 100]],
      [['SCI Les Tilleuls', 'LGR-2026-1', '900,00', 1, 2, '05/01/2027', 'Oui']],
      [['Recouvré (€)', '1250,00', '1000,00', '250,00', 25]],
    ]);
  });

  it('write a workbook of several sheets, never twice the same name', () => {
    const files = unzipSync(
      toXlsxBook([
        { name: 'Chiffres clés', blocks: [{ header: ['A'], rows: [] }] },
        { name: 'Chiffres clés', blocks: [{ header: ['B'], rows: [] }] },
      ]),
    );
    expect(strFromU8(files['xl/workbook.xml']!)).toContain(
      '<sheet name="Chiffres clés" sheetId="1" r:id="rId1"/><sheet name="Chiffres clés (2)" sheetId="2" r:id="rId2"/>',
    );
    expect(strFromU8(files['xl/_rels/workbook.xml.rels']!)).toContain(
      'Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"',
    );
    expect(strFromU8(files['xl/worksheets/sheet2.xml']!)).toContain('>B<');
  });
});
