import {
  type PaymentMethod,
  remittanceNature,
  PAYMENT_METHOD_LABELS,
  CASE_NOTE_KIND,
  formatCents,
  formatSiren,
  monthlyReportName,
  PORTAL_STATUS_LABELS,
  type PortalStatus,
} from '@legarec/contracts';
import { renderPage, Statement, type StatementData, type FirmLine } from '@legarec/documents';
import { createElement } from 'react';
import type { Transaction } from '../../platform/database/database';
import { conflict, notFound } from '../../platform/errors/api-error';
import { dayOf, startOfDay } from '../../platform/format';
import { charteAssets } from '../../platform/pdf/charte';
import { FirmIncomplete, type PdfRenderer } from '../../platform/pdf/pdf';
import type { RateLimit } from '../../platform/limits/rate-limits';
import type { JobDefinition } from '../../platform/queue/jobs';
import type { Outbox } from '../../platform/queue/outbox';
import { firmLine } from '../settings/firm-line';
import { SettingValues } from '../settings/values';

/** What `app.creditor_statement` reads: amounts in cents, days as `2026-12-05`; `debtor` null on a case anonymized. */
export interface StatementPrint {
  creditor: { name: string; legalName: string };
  from: string;
  to: string;
  cases: {
    reference: string;
    externalReference: string | null;
    debtor: string | null;
    status: string;
    openedOn: string;
    confided: number;
    recovered: number;
  }[];
  payments: { on: string; reference: string; externalReference: string | null; debtor: string | null; method: string; amount: number; bounced: boolean }[];
  remittances: { on: string; count: number; collected: number; fee: number; net: number }[];
}

/** What `app.remittance_statement` reads of one remittance: its lines, each payment remitted or opening fee (lot P). */
export interface RemittancePrint {
  on: string;
  paid: boolean;
  invoice: string | null;
  payments: number;
  collected: number;
  feeNet: number;
  feeVat: number;
  feeGross: number;
  credits: number;
  /** Cheques unpaid after an earlier remittance, taken back by this one (question 297); absent from a statement read before. */
  clawbacks?: number;
  net: number;
  lines: {
    kind: 'PAYMENT' | 'OPENING_FEE';
    on: string | null;
    reference: string;
    externalReference: string | null;
    debtor: string | null;
    method: PaymentMethod | null;
    /** Collected by the creditor itself (30/12/2026): nothing of it is transferred. */
    direct?: boolean;
    amount: number;
    feeNet: number;
    feeVat: number;
  }[];
}

/** Chromium writes each one: a few dozen an hour for an account, never hundreds. */
export const STATEMENT_PDFS: RateLimit = { name: 'statement-pdfs', max: 60, seconds: 3_600 };
const FIRM_FIELDS = ['name', 'address', 'phone', 'siren'] as const;
/** And its e-mail, its legal form and its RCS, printed once typed, never required. */
type Firm = Record<(typeof FIRM_FIELDS)[number], string> & Pick<FirmLine, 'email' | 'legalForm' | 'rcs'>;
const STATUS: Record<string, PortalStatus> = { NEW: 'NEW', PLAN: 'PLAN', ON_HOLD: 'ON_HOLD', LITIGATION: 'LITIGATION', SETTLED: 'SETTLED', LOST: 'LOST' };
const METHODS: Record<string, string> = PAYMENT_METHOD_LABELS;
/** The status of a case as the creditor reads it in its space. */
export const portalStatusLabel = (status: string) => PORTAL_STATUS_LABELS[STATUS[status] ?? 'REMINDING'];
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/');
const money = (cents: number) => formatCents(cents, { decimals: 'always' });
const debtorOf = (name: string | null) => name ?? 'Débiteur anonymisé';

export const readStatementPrint = async (tx: Transaction, creditor: string, from: string, to: string): Promise<StatementPrint> => {
  const [row] = await tx.$queryRaw<{ data: StatementPrint }[]>`SELECT app.creditor_statement(${creditor}::uuid, ${from}::date, ${to}::date) AS data`;
  return row!.data;
};

export const readRemittancePrint = async (tx: Transaction, creditor: string, remittance: string): Promise<RemittancePrint> => {
  const [row] = await tx.$queryRaw<{ data: RemittancePrint }[]>`SELECT app.remittance_statement(${creditor}::uuid, ${remittance}::uuid) AS data`;
  return row!.data;
};

/** « Relevé de reversement »: what the remittance itself holds, printed before the statement of its period. */
function remittanceView(print: RemittancePrint) {
  return {
    on: day(print.on),
    state: print.paid ? `Versé le ${day(print.on)}` : `Validé le ${day(print.on)}, virement à venir`,
    invoice: print.invoice ?? '',
    payments: String(print.payments),
    collected: money(print.collected),
    feeNet: money(print.feeNet),
    feeVat: money(print.feeVat),
    feeGross: money(print.feeGross),
    credits: print.credits > 0 ? money(print.credits) : '',
    clawbacks: (print.clawbacks ?? 0) > 0 ? money(print.clawbacks!) : '',
    net: money(print.net),
    lines: print.lines.map((item) => ({
      on: item.on ? day(item.on) : '',
      reference: item.reference,
      externalReference: item.externalReference ?? '',
      debtor: debtorOf(item.debtor),
      nature: remittanceNature(item),
      amount: item.kind === 'OPENING_FEE' ? '' : money(item.amount),
      feeNet: money(item.feeNet),
      feeVat: money(item.feeVat),
    })),
  };
}

/** A written report sent for the month (question 313): its four parts, when it was sent, and whether the assistant helped. */
export interface WrittenReport {
  synthesis: string;
  actions: string;
  attention: string;
  recommendations: string;
  sentOn: string;
  assisted: boolean;
}
const paragraphs = (text: string) =>
  text
    .split(/\n+/u)
    .map((line) => line.trim())
    .filter(Boolean);

/** The parts of a written report as the PDF prints them, the empty ones left out (question 432 for the closing line). */
export function writtenView(written: WrittenReport) {
  return {
    parts: [
      ['Synthèse', written.synthesis],
      ['Actions menées', written.actions],
      ['Points d’attention', written.attention],
      ['Recommandations et prochaines étapes', written.recommendations],
    ]
      .map(([title, text]) => ({ title: title!, paragraphs: paragraphs(text!) }))
      .filter((part) => part.paragraphs.length > 0),
    note: `Rapport établi par le service recouvrement le ${day(written.sentOn)}.${
      written.assisted ? ' Texte préparé avec l’assistant IA du cabinet, relu et validé par un collaborateur.' : ''
    }`,
  };
}

/** The written report sent for a whole month, read by the application once the statement is allowed; null otherwise. */
export async function readWrittenReport(tx: Transaction, creditor: string, from: string, to: string): Promise<WrittenReport | null> {
  if (!monthlyReportName(from, to)) return null;
  const row = await tx.creditorReport.findFirst({
    where: { creditorId: creditor, month: new Date(`${from}T00:00:00Z`), status: 'SENT' },
    select: { id: true, synthesis: true, actions: true, attention: true, recommendations: true, sentAt: true },
  });
  if (!row?.sentAt) return null;
  const assisted = (await tx.aiReportComment.count({ where: { reportId: row.id, decision: 'ACCEPTED' } })) > 0;
  return {
    synthesis: row.synthesis,
    actions: row.actions,
    attention: row.attention,
    recommendations: row.recommendations,
    sentOn: dayOf(row.sentAt),
    assisted,
  };
}

/** A note of the team written for the creditor (21/12/2026). */
export interface CreditorNote {
  on: string;
  reference: string;
  text: string;
}
/** More than a report ever holds: beyond, the latest ones are kept. */
const NOTES_MAX = 200;

/**
 * The notes written for the creditor during the period, read by the application once the statement is allowed; the oldest
 * first. None of a case anonymized since.
 */
export async function readCreditorNotes(tx: Transaction, creditor: string, from: string, to: string): Promise<CreditorNote[]> {
  const next = new Date(Date.parse(`${to}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const events = await tx.caseEvent.findMany({
    where: {
      creditorId: creditor,
      kind: CASE_NOTE_KIND,
      visibleToCreditor: true,
      detail: { not: null },
      occurredAt: { gte: startOfDay(from), lt: startOfDay(next) },
      case: { anonymizedAt: null },
    },
    orderBy: { occurredAt: 'desc' },
    take: NOTES_MAX,
    select: { detail: true, occurredAt: true, case: { select: { reference: true } } },
  });
  return events.toReversed().map((event) => ({ on: dayOf(event.occurredAt), reference: event.case.reference, text: event.detail! }));
}

/** What the statement prints: the same lines as the CSV of the portal (question 197), after a remittance's own. */
export function statementView(
  print: StatementPrint,
  firm: Firm,
  today: string,
  remittance: RemittancePrint | null = null,
  written: WrittenReport | null = null,
  notes: readonly CreditorNote[] = [],
): StatementData {
  const received = print.payments.filter((item) => !item.bounced).reduce((sum, item) => sum + item.amount, 0);
  return {
    firm: { ...firm, siren: formatSiren(firm.siren) },
    creditor: print.creditor,
    period: { from: day(print.from), to: day(print.to) },
    today: day(today),
    remittance: remittance ? remittanceView(remittance) : null,
    // A whole calendar month: « Rapport mensuel – novembre 2026 » (lot P).
    report: remittance ? null : monthlyReportName(print.from.slice(0, 10), print.to.slice(0, 10)),
    // The written report of the month (question 313), once the Director sent it.
    written: !remittance && written ? writtenView(written) : null,
    totals: {
      received: money(received),
      remitted: money(print.remittances.reduce((sum, item) => sum + item.net, 0)),
      cases: String(print.cases.length),
    },
    cases: print.cases.map((item) => ({
      reference: item.reference,
      externalReference: item.externalReference ?? '',
      debtor: debtorOf(item.debtor),
      status: portalStatusLabel(item.status),
      openedOn: day(item.openedOn),
      confided: money(item.confided),
      recovered: money(item.recovered),
    })),
    payments: print.payments.map((item) => ({
      on: day(item.on),
      reference: item.reference,
      externalReference: item.externalReference ?? '',
      debtor: debtorOf(item.debtor),
      method: METHODS[item.method] ?? item.method,
      state: item.bounced ? 'Impayé' : 'Reçu',
      amount: money(item.amount),
    })),
    // In the monthly report and the statement of a period, never in that of a remittance.
    notes: remittance
      ? []
      : notes.map((note) => ({
          on: day(note.on),
          reference: note.reference,
          debtor: print.cases.find((item) => item.reference === note.reference)?.debtor ?? '',
          paragraphs: paragraphs(note.text),
        })),
    remittances: print.remittances.map((item) => ({
      on: day(item.on),
      count: String(item.count),
      collected: money(item.collected),
      fee: money(item.fee),
      net: money(item.net),
    })),
  };
}

/**
 * Asked by the creditor or the team: one's former request removed, then the worker writes it. With a remittance, the
 * « Relevé de reversement » (lot P): its own lines, then the statement of the period.
 */
export async function askStatementPdf(
  tx: Transaction,
  outbox: Outbox,
  creditor: string,
  from: string,
  to: string,
  remittance?: string,
): Promise<{ id: string }> {
  // PostgreSQL checks who reads, and that the creditor (and its remittance) exists, before anything is kept.
  await readStatementPrint(tx, creditor, from, to);
  if (remittance) await readRemittancePrint(tx, creditor, remittance);
  const [me] = await tx.$queryRaw<{ id: string }[]>`SELECT app.user_id() AS id`;
  await tx.statementPdf.deleteMany({ where: { requestedBy: me!.id } });
  const made = await tx.statementPdf.create({
    data: {
      requestedBy: me!.id,
      creditorId: creditor,
      periodFrom: new Date(`${from}T00:00:00Z`),
      periodTo: new Date(`${to}T00:00:00Z`),
      remittanceId: remittance ?? null,
    },
    select: { id: true },
  });
  await outbox.add({ queue: 'pdf', name: 'statement-pdf', payload: { request: made.id } });
  return made;
}

/** The PDF once written, read once: it names debtors, and is removed as soon as it is served. 409 while it is written. */
export async function takeStatementPdf(tx: Transaction, id: string): Promise<{ bytes: Buffer; name: string; creditorId: string; remittance: boolean }> {
  const row = await tx.statementPdf.findUnique({
    where: { id },
    select: { status: true, failure: true, pdf: true, periodFrom: true, periodTo: true, creditorId: true, remittanceId: true },
  });
  if (!row) throw notFound();
  if (row.status === 'PENDING') throw conflict('NOT_READY');
  await tx.statementPdf.deleteMany({ where: { id } });
  if (row.status === 'FAILED' || !row.pdf) throw conflict(row.failure ?? 'NOT_AVAILABLE');
  const from = row.periodFrom.toISOString().slice(0, 10);
  const to = row.periodTo.toISOString().slice(0, 10);
  // The period alone in the name, as the CSV, or the day of the remittance: nothing of a person.
  const month = monthlyReportName(from, to) ? from.slice(0, 7) : null;
  const name = row.remittanceId ? `releve-reversement-${to}.pdf` : month ? `rapport-mensuel-${month}.pdf` : `releve-${from}-au-${to}.pdf`;
  return { bytes: Buffer.from(row.pdf), name, creditorId: row.creditorId, remittance: row.remittanceId !== null };
}

/** « Relevé » in PDF: written for whoever asked, with their rights read again, as the PDF of an invoice. */
export const statementPdfJobs = (pdf: PdfRenderer, templates: string): Record<string, JobDefinition> => {
  const assets = charteAssets(templates);
  return {
    'statement-pdf': {
      from: ['STAFF', 'CREDITOR'],
      // Writes nothing outside: written again, the same PDF.
      repeatable: true,
      run: async ({ payload, asAuthor, authorize }) => {
        const id = String(payload.request);
        const asApplication = await authorize(async (tx) => (await tx.statementPdf.count({ where: { id } })) === 1);
        const print = await asAuthor(async (tx) => {
          const row = await tx.statementPdf.findUnique({
            where: { id },
            select: { creditorId: true, periodFrom: true, periodTo: true, status: true, remittanceId: true },
          });
          if (!row || row.status !== 'PENDING') return null;
          const period = await readStatementPrint(tx, row.creditorId, row.periodFrom.toISOString().slice(0, 10), row.periodTo.toISOString().slice(0, 10));
          return { period, creditorId: row.creditorId, remittance: row.remittanceId ? await readRemittancePrint(tx, row.creditorId, row.remittanceId) : null };
        });
        if (!print) return;
        // A creditor reads no setting: the firm, as on every letter, is read by the application once the statement is allowed.
        const settings = await asApplication((tx) => SettingValues.read(tx));
        const written = print.remittance
          ? null
          : await asApplication((tx) => readWrittenReport(tx, print.creditorId, print.period.from.slice(0, 10), print.period.to.slice(0, 10)));
        const notes = print.remittance
          ? []
          : await asApplication((tx) => readCreditorNotes(tx, print.creditorId, print.period.from.slice(0, 10), print.period.to.slice(0, 10)));
        const facts = {
          print: print.period,
          remittance: print.remittance,
          firm: firmLine(settings),
        };
        const done = (change: { status: 'READY'; pdf: Buffer } | { status: 'FAILED'; failure: string }) =>
          asApplication((tx) =>
            tx.statementPdf.updateMany({
              where: { id, status: 'PENDING' },
              data: { ...change, pdf: change.status === 'READY' ? new Uint8Array(change.pdf) : null },
            }),
          );
        if (FIRM_FIELDS.some((field) => !facts.firm[field].trim())) {
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
          return;
        }
        try {
          await done({
            status: 'READY',
            pdf: await pdf.render(
              renderPage(
                createElement(Statement, { data: statementView(facts.print, facts.firm, dayOf(new Date()), facts.remittance, written, notes), assets }),
              ),
            ),
          });
        } catch (error) {
          if (!(error instanceof FirmIncomplete)) throw error;
          await done({ status: 'FAILED', failure: 'FIRM_INCOMPLETE' });
        }
      },
    },
  };
};
