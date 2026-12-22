import {
  changeOf,
  formatCents,
  kpiChangeText,
  STANDARD_SECTIONS,
  type ReportExtras,
  type ReportSection,
  type ReportTemplateBody,
  type reportsData,
  type reportsPeriod,
} from '@legarec/contracts';
import { renderPage, Report, type ReportData, type ReportPart } from '@legarec/documents';
import { createElement } from 'react';
import type { z } from 'zod';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { dayOf, startOfDay } from '../../platform/format';
import type { RateLimit } from '../../platform/limits/rate-limits';
import type { Outbox } from '../../platform/queue/outbox';
import { charteAssets } from '../../platform/pdf/charte';
import { PLACEHOLDER, type PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition } from '../../platform/queue/jobs';
import { reportCommentOutput } from '../../ai/prompts/report-comment';
import { SettingValues } from '../settings/values';
import { extrasOf, readReportExtras } from './report-extras';
import { readTemplate } from './report-templates';
import { readReports } from './reports.service';

type Data = z.infer<typeof reportsData>;
type Period = z.infer<typeof reportsPeriod>;
/** As the PDF of the statements: sixty an hour each. */
export const REPORT_PDFS: RateLimit = { name: 'report-pdfs', max: 60, seconds: 3_600 };
const PERIOD_TITLES: Record<Period, string> = { month: 'Rapport du mois', quarter: 'Rapport du trimestre', year: 'Rapport de l’année' };
const SCOPES: Record<Data['scope'], string> = { GLOBAL: 'tous les dossiers', TEAM: 'les dossiers de l’équipe', PERSONAL: 'vos dossiers' };

/** « Générer le PDF » (question 272): asked by whoever reads the reports, for a period and a creditor, or all of theirs. */
export async function askReportPdf(tx: Transaction, outbox: Outbox, creditor: string, period: Period, template: string | null = null): Promise<{ id: string }> {
  const only = creditor === 'all' ? null : creditor;
  // A creditor read by nobody here: not found, as the screen says nothing of it.
  if (only && !(await tx.creditor.findUnique({ where: { id: only }, select: { id: true } }))) throw notFound();
  const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
  await tx.reportPdf.deleteMany({ where: { requestedBy: me!.id } });
  const made = await tx.reportPdf.create({ data: { requestedBy: me!.id, creditorId: only, period, templateId: template }, select: { id: true } });
  await outbox.add({ queue: 'pdf', name: 'report-pdf', payload: { request: made.id } });
  return made;
}

/** The PDF once written, read once by whoever asked, then removed; 409 while it is written. A neutral name. */
export async function takeReportPdf(tx: Transaction, id: string): Promise<{ bytes: Buffer; name: string; creditorId: string | null }> {
  const row = await tx.reportPdf.findUnique({ where: { id }, select: { status: true, failure: true, pdf: true, creditorId: true, createdAt: true } });
  if (!row) throw notFound();
  if (row.status === 'PENDING') throw conflict('NOT_READY');
  await tx.reportPdf.deleteMany({ where: { id } });
  if (row.status === 'FAILED' || !row.pdf) throw conflict(row.failure ?? 'NOT_AVAILABLE');
  return { bytes: Buffer.from(row.pdf), name: `rapport-${dayOf(row.createdAt).slice(0, 7)}.pdf`, creditorId: row.creditorId };
}

const MONTHS = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone: 'UTC' });
/** A day in words, as the charte writes it: « 1er décembre 2026 », « 6 décembre 2026 ». */
export function inWords(iso: string): string {
  const day = Number(iso.slice(8, 10));
  return `${day === 1 ? '1er' : day} ${MONTHS.format(new Date(`${iso.slice(0, 7)}-15T12:00:00Z`))}`;
}
/** The first day of the period that ends on `today`. */
function startOf(period: Period, today: string): string {
  if (period === 'year') return `${today.slice(0, 4)}-01-01`;
  if (period === 'month') return `${today.slice(0, 7)}-01`;
  const month = Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 + 1;
  return `${today.slice(0, 4)}-${String(month).padStart(2, '0')}-01`;
}
const cents = (value: number) => formatCents(value, { decimals: 'always' });
/** A share as the width of its bar, in whole percents. */
const wholeWidth = (percent: number) => Math.min(100, Math.max(0, Math.round(percent)));
const KICKERS: Record<Period, string> = { month: 'Rapport mensuel', quarter: 'Rapport trimestriel', year: 'Rapport annuel' };

/** The comment of the period, once a colleague applied it: shown as proposed by the AI, with who checked it. */
export interface ValidatedComment {
  paragraphs: string[];
  by: string;
  on: string;
}

/** What the report prints: the figures of the screen for one period, as the charte writes them. */
export function reportView(
  data: Data,
  period: Period,
  creditor: string | null,
  today: string,
  comment: ValidatedComment | null = null,
  madeOn = today,
  template: Pick<ReportTemplateBody, 'name' | 'sections'> | null = null,
  extras: ReportExtras = {},
): ReportData {
  const current = data.periods[period];
  // The bars drawn in the page (11/12/2026): each amount against the largest one of the period, in whole percents.
  const largest = Math.max(0, ...current.bars.flatMap((item) => [item.entrusted, item.recovered]));
  const width = (value: number) => (largest > 0 ? Math.round((value / largest) * 100) : 0);
  const percent = (value: number) => `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`;
  const rateOf = (recovered: number, entrusted: number) => (entrusted > 0 ? percent((recovered / entrusted) * 100) : '—');
  const entrusted = current.bars.reduce((sum, item) => sum + item.entrusted, 0);
  const recovered = current.bars.reduce((sum, item) => sum + item.recovered, 0);
  const ofTeam = (key: 'calls' | 'promises' | 'reminders' | 'recovered') => data.team.reduce((sum, item) => sum + item.periods[period][key], 0);
  // The parts of the template, in its order (17/12/2026); the standard report prints them all.
  const sections: ReportSection[] = template?.sections ?? STANDARD_SECTIONS;
  return {
    kicker: KICKERS[period],
    title: `${template?.name ?? PERIOD_TITLES[period]} · ${current.text.replace(/\s*\(au [^)]*\)$/u, '')}`,
    parts: sections satisfies ReportPart[],
    span: `Du ${inWords(startOf(period, today))} au ${inWords(today)}`,
    scope: `${creditor ?? 'Tous les créanciers'} · ${SCOPES[data.scope]}`,
    madeOn: inWords(madeOn),
    kpis: current.kpis.map((item) => ({
      label: item.label,
      value: item.cents === undefined ? item.value : cents(item.cents),
      // « sur 1 108 » stays whole: a number is never cut at the end of a line.
      delta: item.delta.replace(/(\d) (?=\d)/gu, '$1\u00a0'),
      tone: item.tone === 'good' || item.tone === 'bad' ? item.tone : '',
      change: item.change ? kpiChangeText(item.change) : null,
      width: item.percent === undefined ? null : wholeWidth(item.percent),
    })),
    comment: comment && {
      paragraphs: comment.paragraphs,
      note: `Proposé par l’IA à partir des seuls chiffres de la période, relu et validé par ${comment.by} le ${inWords(comment.on)}.`,
    },
    bars: current.bars.map((item) => ({
      label: item.label,
      entrusted: cents(item.entrusted),
      recovered: cents(item.recovered),
      rate: rateOf(item.recovered, item.entrusted),
      entrustedWidth: width(item.entrusted),
      recoveredWidth: width(item.recovered),
    })),
    // The sum of the period, once there are two lines to add.
    barsTotal: current.bars.length > 1 ? { entrusted: cents(entrusted), recovered: cents(recovered), rate: rateOf(recovered, entrusted) } : null,
    // Without a closed case every share is 0: the part says so, rather than print zeros.
    outcomes: data.outcomes.some((item) => item.percent > 0)
      ? data.outcomes.map((item) => ({ label: item.label, value: percent(item.percent), width: wholeWidth(item.percent) }))
      : [],
    promisesKept: data.promisesKept === null ? null : percent(data.promisesKept),
    teamTitle: data.scope === 'PERSONAL' ? 'Vos résultats' : 'Performance des gestionnaires',
    team: data.team.map((item) => {
      const figures = item.periods[period];
      return {
        name: item.name,
        cases: item.cases.toLocaleString('fr-FR'),
        calls: figures.calls.toLocaleString('fr-FR'),
        promises: figures.promises.toLocaleString('fr-FR'),
        reminders: figures.reminders.toLocaleString('fr-FR'),
        recovered: cents(figures.recovered),
        kept: item.kept === null ? '—' : percent(item.kept),
        rate: `${item.rate.toLocaleString('fr-FR')} %`,
      };
    }),
    teamTotal:
      data.team.length > 1
        ? {
            cases: data.team.reduce((sum, item) => sum + item.cases, 0).toLocaleString('fr-FR'),
            calls: ofTeam('calls').toLocaleString('fr-FR'),
            promises: ofTeam('promises').toLocaleString('fr-FR'),
            reminders: ofTeam('reminders').toLocaleString('fr-FR'),
            recovered: cents(ofTeam('recovered')),
          }
        : null,
    // Question 471: the aged balance of the dashboard, the plans that run, each key figure against the previous period.
    aging: (extras.aging ?? []).map((item) => ({
      label: item.label,
      amount: cents(item.amount),
      share: percent(item.percent),
      width: wholeWidth(item.percent),
    })),
    agingAny: (extras.aging ?? []).some((item) => item.amount > 0),
    periodText: data.periods[period].text.replace(/\s*\(au [^)]*\)$/u, ''),
    agingTotal: cents((extras.aging ?? []).reduce((sum, item) => sum + item.amount, 0)),
    plans: (extras.plans ?? []).slice(0, PLANS_SHOWN).map((item) => ({
      debtor: item.debtor,
      reference: item.reference,
      total: cents(item.total),
      installments: `${item.paid.toLocaleString('fr-FR')} / ${(item.paid + item.remaining).toLocaleString('fr-FR')}`,
      next: item.nextDue ? `${item.nextDue.slice(8, 10)}/${item.nextDue.slice(5, 7)}/${item.nextDue.slice(0, 4)}` : '—',
      late: item.late ? 'En retard' : 'À jour',
    })),
    plansMore: Math.max(0, (extras.plans ?? []).length - PLANS_SHOWN),
    comparisonSpan: extras.comparison ? `Face à ${extras.comparison.previousText.replace(/\s*\(au [^)]*\)$/u, '')}, à la même date` : '',
    comparison: (extras.comparison?.rows ?? []).map((item) => {
      const { difference, change } = changeOf(item);
      const shown = (value: number | null, signed = false) =>
        value === null
          ? '—'
          : `${signed && value > 0 ? '+' : ''}${item.kind === 'money' ? cents(value) : `${value.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} ${signed ? 'pt' : '%'}`}`;
      return {
        label: item.label,
        current: shown(item.current),
        previous: shown(item.previous),
        difference: shown(difference, true),
        change: change === null ? '—' : `${change > 0 ? '+' : ''}${change.toLocaleString('fr-FR', { maximumFractionDigits: 1 })} %`,
      };
    }),
  };
}
/**
 * What a report prints under its logo (19/12/2026): the name and the address of the firm, its legal form and its RCS, each
 * once typed in Paramètres › Cabinet, never a value between brackets.
 */
export function reportHead(settings: SettingValues): Pick<ReportData, 'sender' | 'identity'> {
  const typed = (field: string) => {
    const value = settings.text('firm', 'cabinet', field);
    return PLACEHOLDER.test(value) ? '' : value;
  };
  const line = (fields: string[]) => fields.map(typed).filter(Boolean).join(' · ');
  return { sender: line(['name', 'address']), identity: line(['legalForm', 'rcs']) };
}

/** The plans printed in the PDF; the Excel file has them all. */
const PLANS_SHOWN = 200;

/**
 * The comment that whoever asked the PDF applied for this creditor and this period, today (the figures are those of
 * today): the last one only. Ignored, undone or never applied: the PDF has none.
 */
export async function validatedComment(tx: Transaction, creditor: string | null, period: Period, today: string): Promise<ValidatedComment | null> {
  const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
  const last = await tx.aiReportComment.findFirst({
    where: { askedBy: me!.id, creditorId: creditor, period, reportId: null, askId: null, outcome: 'SUGGESTED', createdAt: { gte: startOfDay(today) } },
    orderBy: { createdAt: 'desc' },
    select: { output: true, decision: true, decidedBy: true, decidedAt: true },
  });
  const parsed = reportCommentOutput.safeParse(last?.output);
  if (!last || last.decision !== 'ACCEPTED' || !last.decidedBy || !last.decidedAt || !parsed.success) return null;
  const who = await tx.user.findUnique({ where: { id: last.decidedBy }, select: { firstName: true, lastName: true } });
  return { paragraphs: parsed.data.paragraphs, by: who ? `${who.firstName} ${who.lastName}` : 'un collaborateur', on: dayOf(last.decidedAt) };
}

/** Written for whoever asked, with their rights read again: the same cases as their screen, no more. */
export const reportPdfJobs = (pdf: PdfRenderer, templates: string): Record<string, JobDefinition> => {
  const assets = charteAssets(templates);
  return {
    'report-pdf': {
      from: ['STAFF'],
      // Writes nothing outside: written again, the same PDF.
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const id = String(payload.request);
        const asApplication = await authorize(async (tx) => (await tx.reportPdf.count({ where: { id } })) === 1);
        const today = dayOf(new Date());
        const read = await asAuthor(async (tx) => {
          const row = await tx.reportPdf.findUnique({ where: { id }, select: { creditorId: true, period: true, status: true, templateId: true } });
          if (!row || row.status !== 'PENDING') return null;
          const creditor = row.creditorId ? await tx.creditor.findUnique({ where: { id: row.creditorId }, select: { name: true } }) : null;
          if (row.creditorId && !creditor) return { gone: true as const };
          // The template as it is now, read with the rights of whoever asked; removed meanwhile: no PDF.
          const template = row.templateId ? await readTemplate(tx, row.templateId) : null;
          if (row.templateId && !template) return { gone: true as const };
          const period = row.period as Period;
          const comment = !template || template.sections.includes('COMMENT') ? await validatedComment(tx, row.creditorId, period, today) : null;
          const data = await readReports(tx, row.creditorId ?? 'all', today);
          // What the template adds (question 471), with the same rights.
          const extras = await readReportExtras(tx, row.creditorId ?? 'all', period, today, data, extrasOf(template));
          return { view: reportView(data, period, creditor?.name ?? null, today, comment, today, template, extras) };
        });
        if (!read) return;
        const done = (change: { status: 'READY'; pdf: Buffer } | { status: 'FAILED'; failure: string }) =>
          asApplication((tx) =>
            tx.reportPdf.updateMany({
              where: { id, status: 'PENDING' },
              data: { ...change, pdf: change.status === 'READY' ? new Uint8Array(change.pdf) : null },
            }),
          );
        if ('gone' in read) await done({ status: 'FAILED', failure: 'NOT_AVAILABLE' });
        else {
          const head = reportHead(await asApplication((tx) => SettingValues.read(tx)));
          await done({ status: 'READY', pdf: await pdf.render(renderPage(createElement(Report, { data: { ...read.view, ...head }, assets }))) });
        }
      },
    },
  };
};
