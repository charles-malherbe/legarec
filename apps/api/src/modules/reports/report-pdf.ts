import { formatCents, type reportsData, type reportsPeriod } from '@legarec/contracts';
import Handlebars from 'handlebars';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { z } from 'zod';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { dayOf } from '../../platform/format';
import type { RateLimit } from '../../platform/limits/rate-limits';
import type { Outbox } from '../../platform/queue/outbox';
import type { PdfRenderer } from '../../platform/pdf/pdf';
import type { JobDefinition } from '../../platform/queue/jobs';
import { readReports } from './reports.service';

type Data = z.infer<typeof reportsData>;
type Period = z.infer<typeof reportsPeriod>;
/** As the PDF of the statements: sixty an hour each. */
export const REPORT_PDFS: RateLimit = { name: 'report-pdfs', max: 60, seconds: 3_600 };
const PERIOD_TITLES: Record<Period, string> = { month: 'Rapport du mois', quarter: 'Rapport du trimestre', year: 'Rapport de l’année' };
const SCOPES: Record<Data['scope'], string> = { GLOBAL: 'tous les dossiers', TEAM: 'les dossiers de l’équipe', PERSONAL: 'vos dossiers' };
const day = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const euros = (cents: number) => formatCents(cents, { decimals: 'never' });

/** « Générer le PDF » (question 272): asked by whoever reads the reports, for a period and a creditor, or all of theirs. */
export async function askReportPdf(tx: Transaction, outbox: Outbox, creditor: string, period: Period): Promise<{ id: string }> {
  const only = creditor === 'all' ? null : creditor;
  // A creditor read by nobody here: not found, as the screen says nothing of it.
  if (only && !(await tx.creditor.findUnique({ where: { id: only }, select: { id: true } }))) throw notFound();
  const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
  await tx.reportPdf.deleteMany({ where: { requestedBy: me!.id } });
  const made = await tx.reportPdf.create({ data: { requestedBy: me!.id, creditorId: only, period }, select: { id: true } });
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

/** The data of the template `report.hbs`: the figures of the screen for one period, as the export says them. */
export function reportView(data: Data, period: Period, creditor: string | null, today: string) {
  const current = data.periods[period];
  return {
    title: PERIOD_TITLES[period],
    text: current.text,
    scope: `${creditor ?? 'Tous les créanciers'} · ${SCOPES[data.scope]}`,
    madeOn: day(today),
    kpis: current.kpis.map((item) => ({ label: item.label, value: item.value, delta: item.delta })),
    bars: current.bars.map((item) => ({ label: item.label, entrusted: euros(item.entrusted), recovered: euros(item.recovered) })),
    outcomes: [
      ...data.outcomes.map((item) => ({ label: item.label, value: `${item.percent.toLocaleString('fr-FR')} %` })),
      ...(data.promisesKept === null ? [] : [{ label: 'Promesses de paiement tenues', value: `${data.promisesKept.toLocaleString('fr-FR')} %` }]),
    ],
    teamTitle: data.scope === 'PERSONAL' ? 'Vos résultats' : 'Performance des gestionnaires',
    // Unknown without the telephony: a dash, never a zero.
    team: data.team.map((item) => ({
      name: item.name,
      cases: item.cases.toLocaleString('fr-FR'),
      calls: item.calls === null ? '—' : item.calls.toLocaleString('fr-FR'),
      promises: item.promises === null ? '—' : item.promises.toLocaleString('fr-FR'),
      recovered: euros(item.recovered),
      rate: `${item.rate.toLocaleString('fr-FR')} %`,
    })),
  };
}

/** Written for whoever asked, with their rights read again: the same cases as their screen, no more. */
export const reportPdfJobs = (pdf: PdfRenderer, templates: string): Record<string, JobDefinition> => {
  const template = Handlebars.compile(readFileSync(join(templates, 'report.hbs'), 'utf8'), { strict: true });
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
          const row = await tx.reportPdf.findUnique({ where: { id }, select: { creditorId: true, period: true, status: true } });
          if (!row || row.status !== 'PENDING') return null;
          const creditor = row.creditorId ? await tx.creditor.findUnique({ where: { id: row.creditorId }, select: { name: true } }) : null;
          if (row.creditorId && !creditor) return { gone: true as const };
          return { view: reportView(await readReports(tx, row.creditorId ?? 'all', today), row.period as Period, creditor?.name ?? null, today) };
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
        else await done({ status: 'READY', pdf: await pdf.render(template(read.view)) });
      },
    },
  };
};
