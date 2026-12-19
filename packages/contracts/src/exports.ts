import { z } from 'zod';
import type { CaseExchangeItem, CaseListItem } from './cases';
import { caseExchangesQuery, caseSearchQuery, CASE_EXCHANGE_CHANNEL_LABELS, DELIVERY_LABELS, exchangeKindOf } from './cases';
import type { Cents } from './money';
import type { Dashboard } from './dashboard';
import { dashboardQuery } from './dashboard';
import { reportsQuery, teamQuery, type reportsData, type teamData } from './steering';
import { formatDateTime } from './format';
import { toXlsx, XLSX_TYPE } from './xlsx';
import { AI_DECISION_LABELS, AI_FEATURE_LABELS, AI_OUTCOME_LABELS, type AiJournalEntry } from './settings';
import { PLAN_STATE_LABELS, plansQuery, type PaymentPlan } from './collection';

/**
 * CSV files of the lists of the team (tableau de bord, Débiteurs, Rapports, Équipe): built here from the answer of the list
 * itself, by the API and by the simulations alike, so that a file never holds more than its screen. UTF-8 with a BOM, `;`
 * between the cells, amounts and dates in French: a spreadsheet opened in France reads them as numbers and dates.
 */
export const CSV_TYPE = 'text/csv; charset=utf-8';

type Cell = string | number | null;
/** Byte order mark: tells the spreadsheet the file is in UTF-8. */
const BOM = String.fromCharCode(0xfeff);
export interface Block {
  title?: string;
  header: string[];
  rows: Cell[][];
}

/** `48200,50`: a decimal comma and no group separator, so that the spreadsheet computes with it. */
export const csvAmount = (value: Cents): string => (value / 100).toFixed(2).replace('.', ',');
/** `05/12/2026` from `2026-12-05`. */
export const csvDay = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const decimal = (value: number) => String(value).replace('.', ',');

function cell(value: Cell): string {
  if (value === null) return '';
  let text = typeof value === 'number' ? decimal(value) : value;
  // Never a formula: a cell starting with = + @ (or - before anything but a number) is read as text.
  if (/^(?:[=+@\t\r]|-(?!\d))/u.test(text)) text = `'${text}`;
  return /[";\r\n]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
}

export function toCsv(blocks: Block[]): string {
  const lines: string[] = [];
  for (const [index, block] of blocks.entries()) {
    if (index > 0) lines.push('');
    if (block.title) lines.push(cell(block.title));
    lines.push(block.header.map(cell).join(';'));
    for (const row of block.rows) lines.push(row.map(cell).join(';'));
  }
  return `${BOM}${lines.join('\r\n')}\r\n`;
}

/** Neutral names: the list and the day, never a name, a number or a code. */
export type ExportList = 'tableau-de-bord' | 'debiteurs' | 'echanges' | 'courriers' | 'rapports' | 'equipe' | 'journal-ia' | 'echeanciers' | 'rapprochement';
/** The format of an export (13/12/2026): Excel by default, the CSV for whoever asks for it. */
export const exportFormat = z.enum(['xlsx', 'csv']).catch('xlsx').default('xlsx');
export type ExportFormat = z.infer<typeof exportFormat>;
export const exportFileName = (list: ExportList, day: string, format: ExportFormat = 'csv'): string => `${list}-${day}.${format}`;

/** The name of the sheet of the Excel file: the list, as the menu names it. */
const SHEETS: Record<ExportList, string> = {
  'tableau-de-bord': 'Tableau de bord',
  debiteurs: 'Débiteurs',
  echanges: 'Échanges',
  courriers: 'Suivi des courriers',
  rapports: 'Rapports',
  equipe: 'Équipe',
  'journal-ia': 'Journal de l’IA',
  echeanciers: 'Échéanciers',
  rapprochement: 'Rapprochement bancaire',
};
/** The file of an export, in its format: the bytes, their type and a neutral name. */
export function exportOf(blocks: Block[], list: ExportList, day: string, format: ExportFormat): { bytes: Uint8Array; type: string; name: string } {
  const name = exportFileName(list, day, format);
  if (format === 'xlsx') return { bytes: toXlsx(blocks, SHEETS[list]), type: XLSX_TYPE, name };
  return { bytes: new TextEncoder().encode(toCsv(blocks)), type: CSV_TYPE, name };
}

// Queries of the exports: those of the lists, plus the period the screen shows.
export const dashboardPeriod = z.enum(['week', 'month', 'year']);
export const dashboardExportQuery = dashboardQuery.extend({ period: dashboardPeriod.catch('month').default('month'), format: exportFormat });
export const reportsPeriod = z.enum(['month', 'quarter', 'year']);
/** `template`: a template of the firm (17/12/2026), its sheets and columns; absent, the standard export. */
export const reportsExportQuery = reportsQuery.extend({
  period: reportsPeriod.default('year'),
  format: exportFormat,
  template: z.string().min(1).max(64).optional(),
});
export const casesExportQuery = caseSearchQuery.extend({ format: exportFormat });
/** The whole list of the exchanges as the screen filters it (10/12/2026): its pages aside. */
export const caseExchangesExportQuery = caseExchangesQuery.omit({ page: true, size: true }).extend({ format: exportFormat });
export const teamExportQuery = teamQuery.extend({ format: exportFormat });
export const aiJournalExportQuery = z.object({ format: exportFormat });
/** « Exporter » of Échéanciers (17/12/2026): the filters of the list. */
/** The filters of Échéanciers in the URL; the search typed goes in the body. */
export const plansExportQuery = plansQuery.omit({ query: true }).extend({ format: exportFormat });

/** The plans of Échéanciers as the list shows them (17/12/2026): one line each, the next installment and what is unpaid. */
export function plansBlocks(plans: readonly PaymentPlan[]): Block[] {
  return [
    {
      header: [
        'Débiteur',
        'Identifiant',
        'Créancier',
        'Gestionnaire',
        'Montant (€)',
        'Mode',
        'État',
        'Échéances payées',
        'Échéances',
        'Impayées',
        'Prochaine échéance',
        'Montant de la prochaine (€)',
      ],
      rows: plans.map((plan) => {
        const next = plan.installments.find((row) => row.state !== 'PAID');
        return [
          plan.debtor,
          plan.identifier,
          plan.creditor,
          plan.officer ?? 'Sans gestionnaire',
          csvAmount(plan.total),
          plan.method === 'CHEQUE' ? 'Chèque' : 'Virement',
          PLAN_STATE_LABELS[plan.state],
          plan.installments.filter((row) => row.state === 'PAID').length,
          plan.installments.length,
          plan.installments.filter((row) => row.state === 'MISSED').length,
          next ? csvDay(next.date) : '',
          next ? csvAmount(next.amount) : '',
        ];
      }),
    },
  ];
}

const DASHBOARD_PERIODS: Record<z.infer<typeof dashboardPeriod>, string> = { week: 'cette semaine', month: 'ce mois', year: 'cette année' };
export function dashboardBlocks(data: Dashboard, period: z.infer<typeof dashboardPeriod>): Block[] {
  const current = data.periods[period];
  return [
    {
      title: 'Indicateurs clés',
      header: ['Indicateur', 'Valeur'],
      rows: [
        ['Date', csvDay(data.date)],
        ['Encours total (€)', csvAmount(data.outstanding)],
        ['Débiteurs', data.debtors],
        ['Factures', data.invoices],
        ['Échu à plus de 30 jours (€)', csvAmount(data.overdue30)],
        [`Recouvré ${DASHBOARD_PERIODS[period]} (€)`, csvAmount(current.recovered)],
        ['Factures recouvrées', data.invoicesRecovered],
        ['Factures confiées', data.invoicesEntrusted],
        ['Délai moyen de recouvrement (jours)', data.dsoDays],
      ],
    },
    {
      title: 'Créanciers',
      header: ['Créancier', 'SIREN', 'Secteur', 'Débiteurs', 'Factures', 'Encours (€)', 'Recouvré (€)', 'Taux (%)'],
      rows: data.creditors.map((item) => [
        item.name,
        item.siren,
        item.sector,
        item.debtors,
        item.invoices,
        csvAmount(item.outstanding),
        csvAmount(item.recovered),
        item.rate,
      ]),
    },
    {
      title: 'Débiteurs à suivre',
      header: ['Débiteur', 'SIRET', 'Créancier', 'Montant (€)', 'Jours de retard', 'Statut'],
      rows: data.topDebtors.map((item) => [item.name, item.siret, item.creditor, csvAmount(item.amount), item.daysLate, item.statusLabel]),
    },
    {
      title: 'Ancienneté de l’encours',
      header: ['Tranche', 'Montant (€)', 'Part (%)'],
      rows: data.aging.map((item) => [item.label, csvAmount(item.amount), item.percent]),
    },
    {
      title: 'Recouvré par mois',
      header: ['Mois', 'Montant (€)'],
      rows: data.months.map((item) => [item.label, csvAmount(item.amount)]),
    },
  ];
}
export const dashboardCsv = (data: Dashboard, period: z.infer<typeof dashboardPeriod>): string => toCsv(dashboardBlocks(data, period));

export function casesBlocks(items: CaseListItem[]): Block[] {
  return [
    {
      header: [
        'Référence',
        'Débiteur',
        'Identifiant',
        'Créancier',
        'Factures',
        'Montant dû (€)',
        'Jours de retard',
        'Statut',
        'Prochaine action',
        'Échéance',
        'Gestionnaire',
      ],
      rows: items.map((item) => [
        item.reference,
        item.name,
        item.identifier,
        item.creditor,
        item.invoicesLabel,
        csvAmount(item.amount),
        item.daysLate,
        item.statusLabel,
        item.nextAction,
        item.nextDate,
        item.officer ?? 'Non attribué',
      ]),
    },
  ];
}
export const casesCsv = (items: CaseListItem[]): string => toCsv(casesBlocks(items));

const REPORT_PERIODS: Record<z.infer<typeof reportsPeriod>, string> = { month: 'Mois', quarter: 'Trimestre', year: 'Année' };
export function reportsBlocks(data: z.infer<typeof reportsData>, period: z.infer<typeof reportsPeriod>): Block[] {
  const current = data.periods[period];
  return [
    {
      title: `${REPORT_PERIODS[period]} · ${current.text}`,
      header: ['Indicateur', 'Valeur', 'Évolution'],
      rows: current.kpis.map((item) => [item.label, item.value, item.delta]),
    },
    {
      title: 'Créances confiées et montants recouvrés',
      header: ['Période', 'Confié (€)', 'Recouvré (€)'],
      rows: current.bars.map((item) => [item.label, csvAmount(item.entrusted), csvAmount(item.recovered)]),
    },
    {
      title: 'Issue des dossiers clos',
      header: ['Issue', 'Part (%)'],
      rows: [
        ...data.outcomes.map((item): Cell[] => [item.label, item.percent]),
        ...(data.promisesKept === null ? [] : [['Promesses de paiement tenues (30 derniers jours)', data.promisesKept]]),
      ],
    },
    {
      title: data.scope === 'PERSONAL' ? 'Vos résultats' : 'Performance des gestionnaires',
      header: [
        'Gestionnaire',
        'Dossiers',
        'Appels',
        'Promesses',
        'Montant promis (€)',
        'Promesses tenues sur 30 jours (%)',
        'Relances',
        'Relances en retard',
        'Recouvré (€)',
        'Taux (%)',
      ],
      rows: data.team.map((item) => {
        const figures = item.periods[period];
        return [
          item.name,
          item.cases,
          figures.calls,
          figures.promises,
          csvAmount(figures.promisedAmount),
          // No promise fell due (null): an empty cell, never a zero.
          item.kept,
          figures.reminders,
          item.overdueReminders,
          csvAmount(figures.recovered),
          item.rate,
        ];
      }),
    },
  ];
}
export const reportsCsv = (data: z.infer<typeof reportsData>, period: z.infer<typeof reportsPeriod>): string => toCsv(reportsBlocks(data, period));

export function teamBlocks(data: z.infer<typeof teamData>): Block[] {
  // Presence and calls come from the telephony: without it, the file holds none of them. Promises are read by Legarec.
  const calls = data.telephony === true;
  const promises = calls || data.promises === true;
  return [
    {
      header: [
        'Collaborateur',
        'Rôle',
        'Périmètre',
        'Portefeuille',
        'Encaissé (€)',
        ...(calls ? ['Appels', 'Objectif', 'Joints'] : []),
        ...(promises ? ['Promesses', 'Montant promis (€)'] : []),
      ],
      rows: data.agents.map((item) => [
        item.name,
        item.roleLabel,
        item.scope,
        item.book,
        csvAmount(item.cashed),
        ...(calls ? [item.calls, item.goal, item.reached] : []),
        ...(promises ? [item.promises, csvAmount(item.promisedAmount)] : []),
      ]),
    },
  ];
}
export const teamCsv = (data: z.infer<typeof teamData>): string => toCsv(teamBlocks(data));

/** A cost in millionths of a euro, in euros with a decimal comma and every digit: `0,001250`. */
const csvMicroEuros = (micro: number): string => (micro / 1_000_000).toFixed(6).replace('.', ',');

/**
 * The journal of the assistant (Paramètres › Assistant IA), every line it keeps (a year at most), for the Director and the
 * Developer (07/12/2026, question 178): the columns of the screen, never the suggestion nor the text sent, and the
 * reference of a case only for whoever may read it.
 */
export function aiJournalBlocks(items: readonly AiJournalEntry[]): Block[] {
  return [
    {
      header: ['Date', 'Fonction', 'Dossier', 'Collaborateur', 'Résultat', 'Décision', 'Entrée envoyée', 'Modèle', 'Version du prompt', 'Jetons', 'Coût (€)'],
      rows: items.map((item) => [
        formatDateTime(item.at),
        AI_FEATURE_LABELS[item.feature],
        item.caseReference,
        item.colleague,
        AI_OUTCOME_LABELS[item.outcome],
        // As the screen: a decision only for a suggestion that was made.
        item.outcome === 'SUGGESTED' ? AI_DECISION_LABELS[item.decision] : null,
        item.input,
        item.model,
        item.promptVersion,
        item.tokens,
        csvMicroEuros(item.costMicro),
      ]),
    },
  ];
}
export const aiJournalCsv = (items: readonly AiJournalEntry[]): string => toCsv(aiJournalBlocks(items));

/** « Échanges » of Débiteurs (10/12/2026): what the list shows, line by line. */
export function caseExchangesBlocks(items: CaseExchangeItem[]): Block[] {
  return [
    {
      header: ['Date', 'Référence', 'Débiteur', 'Créancier', 'Canal', 'Sens', 'Objet ou extrait', 'Auteur', 'État', 'N° de suivi La Poste', 'Détail'],
      rows: items.map((item) => [
        item.date,
        item.reference,
        item.debtor,
        item.creditor,
        CASE_EXCHANGE_CHANNEL_LABELS[exchangeKindOf(item.channel)],
        item.channel.endsWith('_IN') ? 'Reçu' : 'Envoyé',
        item.title,
        item.author ?? '',
        item.delivery ? DELIVERY_LABELS[item.delivery] : item.channel.endsWith('_IN') ? 'Reçu' : '',
        item.tracking,
        item.text,
      ]),
    },
  ];
}
export const caseExchangesCsv = (items: CaseExchangeItem[]): string => toCsv(caseExchangesBlocks(items));
