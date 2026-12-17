import { z } from 'zod';
import { csvAmount, exportFileName, reportsPeriod, toCsv, CSV_TYPE, type Block, type ExportFormat } from './exports';
import { atMost, ID_MAX } from './limits';
import type { reportsData } from './steering';
import { toXlsxBook, XLSX_TYPE } from './xlsx';

/**
 * Templates of the reports (17/12/2026, « Créer modèle grâce à l'IA pour Génération pdf sur la page Rapport exportation
 * Excel sur la page rapport »): which parts the PDF of Rapports prints, in which order, and which sheets and columns its
 * Excel file holds. Built only from this closed catalogue, by hand or proposed by the assistant: every block is a part the
 * PDF and the export already compute. What does not exist yet (balance âgée, list of the cases…) is never a block: the
 * assistant can only say it is not available (`REPORT_UNAVAILABLE`).
 */
export const REPORT_SECTIONS = ['KEY_FIGURES', 'COMMENT', 'AMOUNTS', 'OUTCOMES', 'TEAM'] as const;
export type ReportSection = (typeof REPORT_SECTIONS)[number];
export const REPORT_SECTION_LABELS: Record<ReportSection, string> = {
  KEY_FIGURES: 'Chiffres clés',
  COMMENT: 'Commentaire de la période',
  AMOUNTS: 'Créances confiées et montants recouvrés',
  OUTCOMES: 'Issue des dossiers clos',
  TEAM: 'Performance des gestionnaires',
};
/** What each part holds, for the screen and for the assistant. */
export const REPORT_SECTION_HINTS: Record<ReportSection, string> = {
  KEY_FIGURES: 'Recouvré, nouvelles créances confiées, taux de recouvrement, honoraires ou irrécouvrable selon la période',
  COMMENT: 'Le commentaire proposé par l’IA et appliqué par vous pour la même période, le même jour ; absent sinon',
  AMOUNTS: 'Confié et recouvré par semaine, par mois du trimestre ou par mois de l’année, avec le taux et le total',
  OUTCOMES: 'Part des dossiers clos recouvrés intégralement, partiellement ou irrécouvrables, et promesses tenues',
  TEAM: 'Dossiers, appels, promesses, relances, recouvré et taux de chaque gestionnaire',
};
/** The standard report: every part, in the order the PDF printed them before the templates. */
export const STANDARD_SECTIONS: ReportSection[] = ['KEY_FIGURES', 'COMMENT', 'AMOUNTS', 'OUTCOMES', 'TEAM'];

/** The sheets of the Excel file, and the columns each one may hold, in their order. */
export const REPORT_SHEET_COLUMNS = {
  KEY_FIGURES: ['LABEL', 'VALUE', 'DETAIL'],
  AMOUNTS: ['PERIOD', 'ENTRUSTED', 'RECOVERED', 'RATE'],
  OUTCOMES: ['OUTCOME', 'SHARE'],
  TEAM: ['NAME', 'CASES', 'CALLS', 'PROMISES', 'PROMISED', 'KEPT', 'REMINDERS', 'OVERDUE', 'RECOVERED', 'RATE'],
} as const;
export type ReportSheet = keyof typeof REPORT_SHEET_COLUMNS;
export const REPORT_SHEETS = Object.keys(REPORT_SHEET_COLUMNS) as ReportSheet[];
export const REPORT_SHEET_LABELS: Record<ReportSheet, string> = {
  KEY_FIGURES: 'Chiffres clés',
  AMOUNTS: 'Confié et recouvré',
  OUTCOMES: 'Issue des dossiers clos',
  TEAM: 'Gestionnaires',
};
export const REPORT_COLUMN_LABELS: { [S in ReportSheet]: Record<(typeof REPORT_SHEET_COLUMNS)[S][number], string> } = {
  KEY_FIGURES: { LABEL: 'Indicateur', VALUE: 'Valeur', DETAIL: 'Évolution' },
  AMOUNTS: { PERIOD: 'Période', ENTRUSTED: 'Confié (€)', RECOVERED: 'Recouvré (€)', RATE: 'Taux (%)' },
  OUTCOMES: { OUTCOME: 'Issue', SHARE: 'Part (%)' },
  TEAM: {
    NAME: 'Gestionnaire',
    CASES: 'Dossiers',
    CALLS: 'Appels',
    PROMISES: 'Promesses',
    PROMISED: 'Montant promis (€)',
    KEPT: 'Promesses tenues sur 30 jours (%)',
    REMINDERS: 'Relances',
    OVERDUE: 'Relances en retard',
    RECOVERED: 'Recouvré (€)',
    RATE: 'Taux (%)',
  },
};

/** Asked for, but not computed by the reports yet: the assistant names them, never invents them. */
export const REPORT_UNAVAILABLE = ['AGED_BALANCE', 'CASE_LIST', 'PAYMENT_PLANS', 'COMPARISON'] as const;
export const REPORT_UNAVAILABLE_LABELS: Record<(typeof REPORT_UNAVAILABLE)[number], string> = {
  AGED_BALANCE: 'Balance âgée',
  CASE_LIST: 'Liste des dossiers',
  PAYMENT_PLANS: 'Dossiers en échéancier',
  COMPARISON: 'Comparaison avec la période précédente',
};

export const REPORT_TEMPLATE_NAME_MAX = 80;
/** Templates of the firm, all together. */
export const REPORT_TEMPLATES_MAX = 30;
export const REPORT_TEMPLATE_ASK_MAX = 500;

const distinct = <T>(items: readonly T[]) => new Set(items).size === items.length;
const columnsShape = <S extends ReportSheet>(sheet: S) => ({
  sheet: z.literal(sheet),
  columns: z
    .array(z.enum(REPORT_SHEET_COLUMNS[sheet]))
    .min(1)
    .max(REPORT_SHEET_COLUMNS[sheet].length)
    .refine(distinct, { error: 'Une colonne ne peut figurer qu’une fois.' }),
});
export const reportTemplateSheet = z.discriminatedUnion('sheet', [
  z.object(columnsShape('KEY_FIGURES')),
  z.object(columnsShape('AMOUNTS')),
  z.object(columnsShape('OUTCOMES')),
  z.object(columnsShape('TEAM')),
]);
const strictSheet = z.discriminatedUnion('sheet', [
  z.strictObject(columnsShape('KEY_FIGURES')),
  z.strictObject(columnsShape('AMOUNTS')),
  z.strictObject(columnsShape('OUTCOMES')),
  z.strictObject(columnsShape('TEAM')),
]);
export type ReportTemplateSheet = z.infer<typeof reportTemplateSheet>;

/** A template as the screen saves it, and as the assistant must answer: only blocks of the catalogue, each once. */
export const reportTemplateBody = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: 'Donnez un nom au modèle.' })
    .max(REPORT_TEMPLATE_NAME_MAX, atMost(REPORT_TEMPLATE_NAME_MAX))
    .regex(/^[^\r\n]*$/u),
  period: reportsPeriod,
  sections: z
    .array(z.enum(REPORT_SECTIONS))
    .min(1, { error: 'Choisissez au moins une partie du PDF.' })
    .max(REPORT_SECTIONS.length)
    .refine(distinct, { error: 'Une partie ne peut figurer qu’une fois.' }),
  sheets: z
    .array(reportTemplateSheet)
    .min(1, { error: 'Choisissez au moins une feuille Excel.' })
    .max(REPORT_SHEETS.length)
    .refine((items) => distinct(items.map((item) => item.sheet)), { error: 'Une feuille ne peut figurer qu’une fois.' }),
});
export type ReportTemplateBody = z.infer<typeof reportTemplateBody>;

/**
 * The answer of the assistant: a template of the catalogue, and what was asked that the reports do not compute. Strict:
 * a key outside the catalogue refuses the whole answer.
 */
export const reportTemplateProposal = z.strictObject({
  name: reportTemplateBody.shape.name,
  period: reportsPeriod,
  sections: reportTemplateBody.shape.sections,
  sheets: z
    .array(strictSheet)
    .min(1)
    .max(REPORT_SHEETS.length)
    .refine((items) => distinct(items.map((item) => item.sheet))),
  unavailable: z.array(z.enum(REPORT_UNAVAILABLE)).max(REPORT_UNAVAILABLE.length).refine(distinct),
});
export type ReportTemplateProposal = z.infer<typeof reportTemplateProposal>;

/** The sentence of whoever asks: what they want, without a name, an amount nor a case. */
export const reportTemplateAsk = z.object({
  request: z
    .string()
    .trim()
    .min(10, { error: 'Décrivez le rapport souhaité en une phrase au moins.' })
    .max(REPORT_TEMPLATE_ASK_MAX, atMost(REPORT_TEMPLATE_ASK_MAX)),
});

export const reportTemplate = reportTemplateBody.extend({
  id: z.string(),
  /** Who wrote it last, and when (« 17/12/2026 »). */
  updatedBy: z.string(),
  updated: z.string(),
  /** Its author, the Director and the manager change or remove it (PostgreSQL decides). */
  editable: z.boolean(),
});
export type ReportTemplate = z.infer<typeof reportTemplate>;
export const reportTemplatesData = z.object({
  /** The assistant may be asked: set on the server and « Modèles de rapport » on in Paramètres › Assistant IA. */
  ai: z.boolean(),
  templates: z.array(reportTemplate),
});

/** One's own proposal, watched by the screen after asking: `waiting` until the worker answered. */
export const reportTemplateSuggestion = z.object({
  waiting: z.boolean(),
  last: z
    .object({
      outcome: z.enum(['SUGGESTED', 'REFUSED_BY_GUARD', 'FAILED', 'OVER_BUDGET']),
      template: reportTemplateBody.nullable(),
      unavailable: z.array(z.enum(REPORT_UNAVAILABLE)),
      decision: z.enum(['PENDING', 'ACCEPTED', 'IGNORED']),
      /** « 17/12/2026 à 14:05 ». */
      made: z.string(),
    })
    .nullable(),
});
export const reportTemplateAsked = z.object({ id: z.string() });

/** « Générer le PDF » with a template, or the standard report without one. */
export const reportPdfRequest = z.object({
  creditor: z.string().min(1).max(64),
  period: reportsPeriod,
  template: z.string().min(1).max(ID_MAX).optional(),
});

type Data = z.infer<typeof reportsData>;
type Period = z.infer<typeof reportsPeriod>;
type Cell = string | number | null;
const rateOf = (recovered: number, entrusted: number): number | null => (entrusted > 0 ? Math.round((recovered / entrusted) * 1000) / 10 : null);

/** The rows of one sheet, every column of the catalogue: the template keeps those it names, in its order. */
function sheetRows(data: Data, period: Period, sheet: ReportSheet): Record<string, Cell>[] {
  const current = data.periods[period];
  switch (sheet) {
    case 'KEY_FIGURES':
      return current.kpis.map((item) => ({ LABEL: item.label, VALUE: item.value, DETAIL: item.delta }));
    case 'AMOUNTS':
      return current.bars.map((item) => ({
        PERIOD: item.label,
        ENTRUSTED: csvAmount(item.entrusted),
        RECOVERED: csvAmount(item.recovered),
        RATE: rateOf(item.recovered, item.entrusted),
      }));
    case 'OUTCOMES':
      return [
        ...data.outcomes.map((item) => ({ OUTCOME: item.label, SHARE: item.percent })),
        ...(data.promisesKept === null ? [] : [{ OUTCOME: 'Promesses de paiement tenues (30 derniers jours)', SHARE: data.promisesKept }]),
      ];
    case 'TEAM':
      return data.team.map((item) => {
        const figures = item.periods[period];
        return {
          NAME: item.name,
          CASES: item.cases,
          CALLS: figures.calls,
          PROMISES: figures.promises,
          PROMISED: csvAmount(figures.promisedAmount),
          KEPT: item.kept,
          REMINDERS: figures.reminders,
          OVERDUE: item.overdueReminders,
          RECOVERED: csvAmount(figures.recovered),
          RATE: item.rate,
        };
      });
  }
}

/** The sheets of a template, from the answer of the screen itself: never more than the reports show to whoever asks. */
export function templateSheets(data: Data, period: Period, template: Pick<ReportTemplateBody, 'sheets'>): { name: string; blocks: Block[] }[] {
  return template.sheets.map((item) => {
    const labels = REPORT_COLUMN_LABELS[item.sheet] as Record<string, string>;
    const rows = sheetRows(data, period, item.sheet);
    const title = item.sheet === 'TEAM' && data.scope === 'PERSONAL' ? 'Vos résultats' : REPORT_SHEET_LABELS[item.sheet];
    return {
      name: title,
      blocks: [
        {
          title: `${title} · ${data.periods[period].text}`,
          header: item.columns.map((column) => labels[column]!),
          rows: rows.map((row) => item.columns.map((column) => row[column] ?? null)),
        },
      ],
    };
  });
}

/** The export of a template: one sheet each in Excel, one block each in the CSV; a neutral name, as every export. */
export function templateExportOf(
  data: Data,
  period: Period,
  template: Pick<ReportTemplateBody, 'sheets'>,
  day: string,
  format: ExportFormat,
): { bytes: Uint8Array; type: string; name: string } {
  const sheets = templateSheets(data, period, template);
  const name = exportFileName('rapports', day, format);
  if (format === 'xlsx') return { bytes: toXlsxBook(sheets), type: XLSX_TYPE, name };
  return { bytes: new TextEncoder().encode(toCsv(sheets.flatMap((sheet) => sheet.blocks))), type: CSV_TYPE, name };
}
