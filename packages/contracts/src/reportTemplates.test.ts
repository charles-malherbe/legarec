import { strFromU8, unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { reportTemplateBody, reportTemplateProposal, templateExportOf, templateSheets } from './reportTemplates';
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
    expect(reportTemplateProposal.safeParse({ ...template, unavailable: ['AGED_BALANCE'] }).success).toBe(true);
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
